import { createHash, randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, rename, unlink, writeFile } from 'fs/promises'
import { basename, join } from 'path'

import type { CatalogCharacter, CatalogView, CatalogWeapon } from '../shared/types'
import { Gf2Database } from './database'

const API = 'https://gf2-bbs-api.exiliumgf.com/wiki/handbook'
const headers = {
  'Content-Type': 'application/json',
  Origin: 'https://gf2-bbs.sunborngame.com',
  Referer: 'https://gf2-bbs.sunborngame.com',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125 Safari/537.36'
}
const numberValue = (value: unknown): number => Number(value ?? 0) || 0
const stringValue = (value: unknown): string => String(value ?? '').trim()
const MAX_IMAGE_BYTES = 16 * 1024 * 1024
const IMAGE_DOWNLOAD_CONCURRENCY = 8
const LOCAL_IMAGE_ORIGIN = 'gf2-image://catalog/'
const LOCAL_IMAGE_FILE = /^[a-f0-9]{32}\.(?:avif|gif|jpg|png|webp)$/

const imageExtension = (contentType: string, bytes: Uint8Array): string => {
  const mime = contentType.split(';', 1)[0].trim().toLowerCase()
  const byMime: Record<string, string> = {
    'image/avif': '.avif',
    'image/gif': '.gif',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp'
  }
  if (byMime[mime]) return byMime[mime]
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return '.png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg'
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'GIF8') return '.gif'
  if (
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  )
    return '.webp'
  if (String.fromCharCode(...bytes.slice(4, 12)).includes('ftypavif')) return '.avif'
  throw new Error(`不支持的图片格式：${mime || '未知格式'}`)
}

const localImageName = (kind: 'character' | 'weapon', id: string, extension: string): string =>
  `${createHash('sha256').update(`${kind}:${id}`).digest('hex').slice(0, 32)}${extension}`

const localImageFileName = (value: string): string => {
  if (!value.startsWith(LOCAL_IMAGE_ORIGIN)) return ''
  try {
    const url = new URL(value)
    const name = decodeURIComponent(url.pathname.slice(1))
    return name && basename(name) === name && LOCAL_IMAGE_FILE.test(name) ? name : ''
  } catch {
    return ''
  }
}

const mapConcurrent = async <T>(
  items: T[],
  concurrency: number,
  visit: (item: T) => Promise<void>
): Promise<void> => {
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      const item = items[cursor++]
      await visit(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()))
}

const requestHandbook = async (type: 1 | 2): Promise<Record<string, unknown>[]> => {
  const response = await fetch(API, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      type,
      hero_param: { attr: 0, role: 0, team: 0 },
      weapon_param: { type: 0, rarity: 0 }
    })
  })
  if (!response.ok) throw new Error(`GF2 图鉴请求失败：HTTP ${response.status}`)
  const payload = (await response.json()) as Record<string, unknown>
  const code = numberValue(payload.Code ?? payload.code)
  if (code !== 0)
    throw new Error(stringValue(payload.Message ?? payload.message) || 'GF2 图鉴接口返回错误')
  const data = (payload.data ?? payload.Data) as Record<string, unknown> | undefined
  return Array.isArray(data?.list) ? (data.list as Record<string, unknown>[]) : []
}

const mapCharacters = (list: Record<string, unknown>[]): CatalogCharacter[] => {
  const seen = new Set<string>()
  return list.flatMap((row) => {
    const id = stringValue(row.hero_id ?? row.id)
    const name = stringValue(row.hero_name ?? row.name)
    if (!id || !name || seen.has(id)) return []
    seen.add(id)
    return [
      {
        id,
        name,
        pic: stringValue(row.pic),
        attribute: numberValue(row.attribute),
        role: numberValue(row.role),
        team: numberValue(row.team)
      }
    ]
  })
}

const mapWeapons = (list: Record<string, unknown>[]): CatalogWeapon[] => {
  const seen = new Set<string>()
  return list.flatMap((row) => {
    const id = stringValue(row.weapon_id ?? row.id)
    const name = stringValue(row.weapon_name ?? row.name)
    if (!id || !name || seen.has(id)) return []
    seen.add(id)
    return [
      {
        id,
        name,
        pic: stringValue(row.pic),
        rarity: numberValue(row.weapon_rarity),
        type: numberValue(row.weapon_type)
      }
    ]
  })
}

const validateSnapshot = (label: string, incoming: number, existing: number): void => {
  if (incoming === 0) throw new Error(`${label}返回了空快照，已保留现有数据`)
  if (existing >= 10 && incoming * 2 < existing)
    throw new Error(`${label}快照数量异常：当前 ${existing}，拉取 ${incoming}，已保留现有数据`)
}

export class CatalogService {
  private pending: Promise<CatalogView> | null = null
  constructor(
    private readonly database: Gf2Database,
    private readonly imageDirectory: string
  ) {}

  get(): CatalogView {
    const view = this.database.getCatalog()
    const localPic = (pic: string): string => {
      const fileName = localImageFileName(pic)
      return fileName && existsSync(join(this.imageDirectory, fileName)) ? pic : ''
    }
    return {
      ...view,
      characters: view.characters.map((item) => ({ ...item, pic: localPic(item.pic) })),
      weapons: view.weapons.map((item) => ({ ...item, pic: localPic(item.pic) }))
    }
  }
  async refresh(): Promise<CatalogView> {
    if (this.pending) return this.pending
    this.pending = this.performRefresh().finally(() => {
      this.pending = null
    })
    return this.pending
  }

  private async performRefresh(): Promise<CatalogView> {
    const previous = this.get()
    const [characterRows, weaponRows] = await Promise.all([requestHandbook(1), requestHandbook(2)])
    const characters = mapCharacters(characterRows)
    const weapons = mapWeapons(weaponRows)
    validateSnapshot('GF2 角色图鉴', characters.length, previous.characters.length)
    validateSnapshot('GF2 武器图鉴', weapons.length, previous.weapons.length)
    await mkdir(this.imageDirectory, { recursive: true })
    const [localizedCharacters, localizedWeapons] = await Promise.all([
      this.localizeImages('character', characters, previous.characters),
      this.localizeImages('weapon', weapons, previous.weapons)
    ])
    const imageFailureCount = localizedCharacters.failures + localizedWeapons.failures
    this.database.replaceCatalog(
      localizedCharacters.items,
      localizedWeapons.items,
      Date.now(),
      imageFailureCount
    )
    return this.get()
  }

  private async localizeImages<T extends CatalogCharacter | CatalogWeapon>(
    kind: 'character' | 'weapon',
    incoming: T[],
    previous: T[]
  ): Promise<{ items: T[]; failures: number }> {
    const existing = new Map(previous.map((item) => [item.id, item.pic]))
    const items = incoming.map((item) => ({ ...item }))
    let failures = 0
    await mapConcurrent(items, IMAGE_DOWNLOAD_CONCURRENCY, async (item) => {
      try {
        item.pic = await this.downloadImage(kind, item.id, item.pic)
      } catch {
        failures += 1
        item.pic = existing.get(item.id) ?? ''
      }
    })
    return { items, failures }
  }

  private async downloadImage(
    kind: 'character' | 'weapon',
    id: string,
    source: string
  ): Promise<string> {
    const url = new URL(source)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('图鉴图片地址无效')
    const response = await fetch(url, {
      headers: { Referer: headers.Referer, 'User-Agent': headers['User-Agent'] }
    })
    if (!response.ok) throw new Error(`图鉴图片下载失败：HTTP ${response.status}`)
    const declaredSize = Number(response.headers.get('content-length') ?? 0)
    if (declaredSize > MAX_IMAGE_BYTES) throw new Error('图鉴图片超过大小限制')
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error('图鉴图片大小无效')
    const extension = imageExtension(response.headers.get('content-type') ?? '', bytes)
    const fileName = localImageName(kind, id, extension)
    const target = join(this.imageDirectory, fileName)
    const temporary = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    await writeFile(temporary, bytes)
    try {
      await rename(temporary, target)
    } catch {
      await unlink(target).catch(() => undefined)
      await rename(temporary, target)
    }
    return `${LOCAL_IMAGE_ORIGIN}${encodeURIComponent(fileName)}`
  }
}

export { imageExtension, localImageFileName, mapCharacters, mapWeapons }
