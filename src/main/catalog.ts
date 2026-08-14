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

const localDay = (timestamp: number): string => {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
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
  constructor(private readonly database: Gf2Database) {}

  get(): CatalogView {
    return this.database.getCatalog()
  }
  needsDailyUpdate(): boolean {
    return localDay(this.get().updatedAt) !== localDay(Date.now())
  }

  async refresh(force = false): Promise<CatalogView> {
    if (!force && !this.needsDailyUpdate()) return this.get()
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
    this.database.replaceCatalog(characters, weapons, Date.now())
    return this.get()
  }
}

export const isCatalogFreshToday = (updatedAt: number, now = Date.now()): boolean =>
  localDay(updatedAt) === localDay(now)
export { mapCharacters, mapWeapons }
