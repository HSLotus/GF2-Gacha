import { readFile } from 'fs/promises'
import { join } from 'path'
import { homedir } from 'os'

export interface Gf2ItemMeta {
  name: string
  type: number
  rank: number
}
interface ItemUnit {
  id: string
  nameId: string
  type: number
  rank: number
}

const readVarint = (buffer: Uint8Array, offset: number): [number, number] => {
  let value = 0
  let shift = 0
  let index = offset
  while (index < buffer.length && shift <= 49) {
    const byte = buffer[index++]
    value += (byte & 0x7f) * 2 ** shift
    if ((byte & 0x80) === 0) break
    shift += 7
  }
  return [value, index]
}

const decodeKey = (buffer: Uint8Array, offset: number): [number, number, number] => {
  const [value, next] = readVarint(buffer, offset)
  return [Math.floor(value / 8), value & 7, next]
}

const skipField = (buffer: Uint8Array, offset: number, wire: number): number => {
  if (wire === 0) return readVarint(buffer, offset)[1]
  if (wire === 1) return Math.min(buffer.length, offset + 8)
  if (wire === 2) {
    const [length, next] = readVarint(buffer, offset)
    return Math.min(buffer.length, next + length)
  }
  if (wire === 5) return Math.min(buffer.length, offset + 4)
  return buffer.length
}

const bytes = (buffer: Uint8Array, start: number, end: number): Uint8Array =>
  buffer.subarray(start, Math.min(end, buffer.length))

export const decodeLanguageMap = (buffer: Uint8Array): Map<string, string> => {
  const result = new Map<string, string>()
  let offset = 0
  while (offset < buffer.length) {
    const [field, wire, next] = decodeKey(buffer, offset)
    offset = next
    if (field !== 1 || wire !== 2) {
      offset = skipField(buffer, offset, wire)
      continue
    }
    const [length, start] = readVarint(buffer, offset)
    const end = start + length
    if (end > buffer.length) break
    const entry = bytes(buffer, start, end)
    let sub = 0
    let id = ''
    let content = ''
    while (sub < entry.length) {
      const [subField, subWire, subNext] = decodeKey(entry, sub)
      sub = subNext
      if (subField === 1 && subWire === 0) {
        const [value, after] = readVarint(entry, sub)
        id = String(value)
        sub = after
      } else if (subField === 2 && subWire === 2) {
        const [size, valueStart] = readVarint(entry, sub)
        const valueEnd = valueStart + size
        content = new TextDecoder().decode(bytes(entry, valueStart, valueEnd))
        sub = valueEnd
      } else sub = skipField(entry, sub, subWire)
    }
    if (id) result.set(id, content)
    offset = end
  }
  return result
}

export const decodeItemData = (buffer: Uint8Array): ItemUnit[] => {
  const result: ItemUnit[] = []
  let offset = 0
  while (offset < buffer.length) {
    const [field, wire, next] = decodeKey(buffer, offset)
    offset = next
    if (field !== 1 || wire !== 2) {
      offset = skipField(buffer, offset, wire)
      continue
    }
    const [length, start] = readVarint(buffer, offset)
    const end = start + length
    if (end > buffer.length) break
    const entry = bytes(buffer, start, end)
    const item: ItemUnit = { id: '', nameId: '', type: 0, rank: 0 }
    let sub = 0
    while (sub < entry.length) {
      const [subField, subWire, subNext] = decodeKey(entry, sub)
      sub = subNext
      if (subField === 1 && subWire === 0) {
        const [value, after] = readVarint(entry, sub)
        item.id = String(value)
        sub = after
      } else if (subField === 2 && subWire === 2) {
        const [size, nameStart] = readVarint(entry, sub)
        const nameEnd = nameStart + size
        const nameEntry = bytes(entry, nameStart, nameEnd)
        let nameOffset = 0
        while (nameOffset < nameEntry.length) {
          const [nameField, nameWire, nameNext] = decodeKey(nameEntry, nameOffset)
          nameOffset = nameNext
          if (nameField === 1 && nameWire === 0) {
            const [value, after] = readVarint(nameEntry, nameOffset)
            item.nameId = String(value)
            nameOffset = after
          } else nameOffset = skipField(nameEntry, nameOffset, nameWire)
        }
        sub = nameEnd
      } else if ((subField === 5 || subField === 6) && subWire === 0) {
        const [value, after] = readVarint(entry, sub)
        item.type = value
        sub = after
      } else if ((subField === 8 || subField === 9) && subWire === 0) {
        const [value, after] = readVarint(entry, sub)
        item.rank = value
        sub = after
      } else sub = skipField(entry, sub, subWire)
    }
    if (item.id) result.push(item)
    offset = end
  }
  return result
}

export const decodeTypeIds = (buffer: Uint8Array): string[] => {
  const allow = new Set(['1', '3', '4', '6', '7'])
  const result: string[] = []
  let offset = 0
  while (offset < buffer.length) {
    const [field, wire, next] = decodeKey(buffer, offset)
    offset = next
    if (field !== 1 || wire !== 2) {
      offset = skipField(buffer, offset, wire)
      continue
    }
    const [length, start] = readVarint(buffer, offset)
    const end = start + length
    if (end > buffer.length) break
    const entry = bytes(buffer, start, end)
    let sub = 0
    let id = ''
    while (sub < entry.length) {
      const [subField, subWire, subNext] = decodeKey(entry, sub)
      sub = subNext
      if (subField === 1 && subWire === 0) {
        const [value, after] = readVarint(entry, sub)
        id = String(value)
        sub = after
      } else sub = skipField(entry, sub, subWire)
    }
    if (allow.has(id) && !result.includes(id)) result.push(id)
    offset = end
  }
  return result.length ? result.sort() : ['1', '3', '4', '6', '7']
}

const readPayload = async (filePath: string): Promise<Uint8Array> => {
  const raw = await readFile(filePath)
  if (raw.length < 4) throw new Error(`GF2 字典文件无效：${filePath}`)
  const offset = raw.readUInt32LE(0) + 4
  if (offset >= raw.length) throw new Error(`GF2 字典文件头无效：${filePath}`)
  return raw.subarray(offset)
}

export const detectTableDirectory = async (): Promise<string> => {
  if (process.platform !== 'win32') throw new Error('GF2 本地字典自动识别仅支持 Windows')
  const logPath = join(homedir(), 'AppData', 'LocalLow', 'SunBorn', '少女前线2：追放', 'Player.log')
  let log: string
  try {
    log = await readFile(logPath, 'utf8')
  } catch {
    throw new Error('无法读取 GF2 Player.log，请先启动一次游戏')
  }
  const matches = [
    ...log.matchAll(
      /\[Subsystems\]\s+Discovering subsystems at path (.+?)[\\/]+UnitySubsystems(?:\r?$)/gm
    )
  ]
  const root = matches.at(-1)?.[1]?.trim()
  if (!root) throw new Error('无法从 GF2 Player.log 中定位游戏目录，请先启动一次游戏')
  return join(root, 'LocalCache', 'Data', 'Table')
}

export const loadLocalDictionary = async (): Promise<{
  itemMap: Map<string, Gf2ItemMeta>
  typeIds: string[]
  tableDir: string
}> => {
  const tableDir = await detectTableDirectory()
  const [lang, items, types] = await Promise.all([
    readPayload(join(tableDir, 'LangPackageTableCnData.bytes')),
    readPayload(join(tableDir, 'ItemData.bytes')),
    readPayload(join(tableDir, 'GachaTypeListData.bytes'))
  ])
  const language = decodeLanguageMap(lang)
  const itemMap = new Map<string, Gf2ItemMeta>()
  decodeItemData(items).forEach((item) =>
    itemMap.set(item.id, {
      name: language.get(item.nameId) ?? '',
      type: item.type,
      rank: item.rank
    })
  )
  if (itemMap.size === 0) throw new Error('GF2 字典解析结果为空，请确认游戏资源已更新完整')
  return { itemMap, typeIds: decodeTypeIds(types), tableDir }
}
