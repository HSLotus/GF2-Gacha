import { EventEmitter } from 'events'
import { randomBytes } from 'crypto'

import type {
  GachaMode,
  GachaSummaryView,
  ManualRecordPayload,
  ManualRecordTarget,
  ModuleStats,
  ProgressEvent,
  UpdateResult
} from '../shared/types'
import { Gf2Database, type StoredRecord } from './database'
import { loadLocalDictionary, type Gf2ItemMeta } from './dictionary'

const GACHA_URL = 'https://gf2-gacha-record.sunborngame.com/list'
const BBS_API = 'https://gf2-bbs-api.sunborngame.com'
const BBS_ORIGIN = 'https://gf2-bbs.sunborngame.com'
const BASE_HEADERS = { Origin: BBS_ORIGIN, Referer: BBS_ORIGIN }
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const text = (value: unknown): string => String(value ?? '').trim()
const objectValue = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export const parseTimeToMs = (input: unknown): number => {
  if (typeof input === 'number')
    return input > 0 && input < 10_000_000_000 ? Math.trunc(input * 1000) : Math.trunc(input)
  const value = text(input)
  if (!value) return 0
  if (/^\d+(\.\d+)?$/.test(value)) return parseTimeToMs(Number(value))
  const normalized = value.includes('T') ? value : value.replace(' ', 'T')
  const parsed = Date.parse(normalized)
  return Number.isNaN(parsed) ? 0 : parsed
}

const timeText = (milliseconds: number): string => new Date(milliseconds).toISOString()
const isWeapon = (value: string): boolean => /武器|weapon/i.test(value)
const itemTypeFor = (meta: Gf2ItemMeta): string => (meta.type === 10 ? '角色' : '武器')
const recordTime = (row: Record<string, unknown>): unknown => row.gacha_timestamp ?? row.time
const recordItemId = (row: Record<string, unknown>): string => text(row.item_id ?? row.item)

interface FetchedRecord {
  recordId: string
  recordTime: number
  name: string
  itemType: string
  rankType: number
  gachaType: string
  poolId: string
  poolName: string
  extra: Record<string, unknown>
}

const nestedText = (root: unknown, ...keys: string[]): string => {
  let current = root
  for (const key of keys) current = objectValue(current)[key]
  return text(current)
}

const resolveUid = async (token: string): Promise<string> => {
  const login = await fetch(`${BBS_API}/login/game_skip`, {
    method: 'POST',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ game_token: token })
  })
  if (!login.ok) throw new Error(`获取 GF2 Web Token 失败：HTTP ${login.status}`)
  const loginBody = (await login.json()) as Record<string, unknown>
  const webToken = nestedText(loginBody, 'data', 'account', 'token')
  if (!webToken) throw new Error('failed to get gf2 web token')
  const info = await fetch(`${BBS_API}/community/member/info`, {
    method: 'POST',
    headers: { ...BASE_HEADERS, Authorization: webToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid: 0 })
  })
  if (!info.ok) throw new Error(`获取 GF2 UID 失败：HTTP ${info.status}`)
  const infoBody = (await info.json()) as Record<string, unknown>
  const uid = nestedText(infoBody, 'data', 'user', 'game_uid')
  if (!uid) throw new Error('failed to resolve gf2 uid')
  return uid
}

const mapRawRecords = (
  rawList: Record<string, unknown>[],
  typeId: string,
  itemMap: Map<string, Gf2ItemMeta>
): FetchedRecord[] => {
  const totals = new Map<number, number>()
  rawList.forEach((row) => {
    const value = parseTimeToMs(recordTime(row))
    totals.set(value, (totals.get(value) ?? 0) + 1)
  })
  const seen = new Map<number, number>()
  return rawList.map((row) => {
    const timestamp = parseTimeToMs(recordTime(row))
    const position = (seen.get(timestamp) ?? 0) + 1
    seen.set(timestamp, position)
    const reverse = (totals.get(timestamp) ?? 1) - position + 1
    const itemId = recordItemId(row)
    const meta = itemMap.get(itemId) ?? { name: '', type: 0, rank: 0 }
    return {
      recordId: `${timestamp}|${typeId}|${String(reverse).padStart(3, '0')}`,
      recordTime: timestamp,
      name: meta.name,
      itemType: itemTypeFor(meta),
      rankType: meta.rank,
      gachaType: typeId,
      poolId: text(row.pool_id),
      poolName: '',
      extra: { itemId, poolId: text(row.pool_id), timeText: timeText(timestamp) }
    }
  })
}

const fetchType = async (
  token: string,
  typeId: string,
  itemMap: Map<string, Gf2ItemMeta>,
  mode: GachaMode,
  lastTime: number,
  progress: (event: ProgressEvent) => void
): Promise<FetchedRecord[]> => {
  let next = ''
  let page = 0
  const rawList: Record<string, unknown>[] = []
  while (true) {
    page += 1
    const form = new URLSearchParams({ type_id: typeId })
    if (next) form.set('next', next)
    const response = await fetch(GACHA_URL, {
      method: 'POST',
      headers: { Authorization: token, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form
    })
    const body = (await response.json()) as Record<string, unknown>
    if (!response.ok || Number(body.code ?? 0) !== 0)
      throw new Error(text(body.message) || `获取 GF2 抽卡记录失败：HTTP ${response.status}`)
    const data = objectValue(body.data)
    const recordsValue = data.list ?? data.record_list ?? data.RecordList
    const rows = Array.isArray(recordsValue) ? recordsValue.map(objectValue) : []
    if (!rows.length) break
    let newCount = 0
    let pageOldest = 0
    for (const row of rows) {
      const timestamp = parseTimeToMs(recordTime(row))
      if (!pageOldest || (timestamp > 0 && timestamp < pageOldest)) pageOldest = timestamp
      if (mode === 'incremental' && lastTime > 0 && timestamp > 0 && timestamp <= lastTime) continue
      rawList.push(row)
      newCount += 1
    }
    progress({ event: 'pageFetched', typeId, page, pageCount: rows.length, newCount })
    if (mode === 'incremental' && lastTime > 0 && pageOldest > 0 && pageOldest <= lastTime) {
      progress({ event: 'stopOnOverlap', typeId, page, reason: 'timeBoundary' })
      break
    }
    next = text(data.next ?? data.Next)
    if (!next) break
    await sleep(120)
  }
  return mapRawRecords(rawList, typeId, itemMap)
}

const manualId = (): string => `manual_${Date.now()}_${randomBytes(2).toString('hex')}`
const normalizeItemType = (value: string): string => (isWeapon(value) ? '武器' : '角色')

export class GachaService extends EventEmitter {
  private running = false
  constructor(private readonly database: Gf2Database) {
    super()
  }

  startUpdate(mode: GachaMode): UpdateResult {
    if (this.running) throw new Error('已有抽卡更新任务正在运行')
    const taskId = `gf2_${Date.now()}_${randomBytes(3).toString('hex')}`
    this.running = true
    void this.runUpdate(taskId, mode).finally(() => {
      this.running = false
    })
    return { taskId }
  }

  private emitProgress(taskId: string, event: ProgressEvent): void {
    this.emit('progress', { ...event, taskId, timestamp: Date.now() })
  }

  private async runUpdate(taskId: string, mode: GachaMode): Promise<void> {
    const progress = (event: ProgressEvent): void => this.emitProgress(taskId, event)
    try {
      const auth = this.database.getAuth()
      if (!auth.token) throw new Error('girlfrontline requires access token')
      const { itemMap, typeIds } = await loadLocalDictionary()
      let uid = auth.uid
      try {
        uid = await resolveUid(auth.token)
      } catch (error) {
        if (!uid) throw error
      }
      this.database.repairRecordMetadata(uid, (itemId) => {
        const meta = itemMap.get(itemId)
        return meta
          ? { name: meta.name, itemType: itemTypeFor(meta), rankType: meta.rank }
          : undefined
      })
      const checkpoints = this.database.getCheckpoints(uid)
      progress({ event: 'checkpointLoaded', uid })
      progress({ event: 'start', types: typeIds })
      const records: FetchedRecord[] = []
      for (const typeId of typeIds) {
        progress({ event: 'typeStart', typeId })
        const fetched = await fetchType(
          auth.token,
          typeId,
          itemMap,
          mode,
          checkpoints.times[typeId] ?? 0,
          progress
        )
        records.push(...fetched)
        progress({ event: 'typeDone', typeId, count: fetched.length })
      }
      const persist = this.database.mergeRecords(uid, records)
      this.database.saveAuth(auth.token, uid)
      progress({ event: 'done', uid, total: records.length, added: persist.added })
      progress({ event: 'completed', uid, total: persist.total, added: persist.added })
    } catch (error) {
      progress({
        event: 'failed',
        message: error instanceof Error ? error.message : '抽卡更新失败'
      })
    }
  }

  getSummary(uid: string): GachaSummaryView {
    const records = this.database.getRecords(uid)
    if (!uid) throw new Error('uid is required')
    const account = this.database.listUIDs().find((row) => row.uid === uid)
    if (!account) throw new Error('gacha account not found')
    const checkpoints = this.database.getCheckpoints(uid)
    const catalog = this.database.getCatalog()
    const characterImages = new Map(catalog.characters.map((row) => [row.name, row.pic]))
    const weaponImages = new Map(catalog.weapons.map((row) => [row.name, row.pic]))
    const summary: GachaSummaryView = {
      gameKey: 'girlfrontline',
      uid,
      total: 0,
      byType: {},
      byRank: {},
      firstTime: 0,
      lastTime: 0,
      lastUpdated: account.lastUpdated,
      lastIdByType: checkpoints.ids,
      lastTimeByType: checkpoints.times,
      typeStats: {},
      modules: {}
    }
    const buckets = new Map<string, StoredRecord[]>()
    for (const record of records) {
      summary.total += 1
      summary.byType[record.gachaType] = (summary.byType[record.gachaType] ?? 0) + 1
      summary.byRank[String(record.rankType)] = (summary.byRank[String(record.rankType)] ?? 0) + 1
      if (!summary.firstTime || (record.recordTime > 0 && record.recordTime < summary.firstTime))
        summary.firstTime = record.recordTime
      if (record.recordTime > summary.lastTime) summary.lastTime = record.recordTime
      const typeStats = summary.typeStats[record.gachaType] ?? {
        total: 0,
        fiveStar: 0,
        fourStar: 0
      }
      typeStats.total += 1
      if (record.rankType === 5) typeStats.fiveStar += 1
      else if (record.rankType === 4) typeStats.fourStar += 1
      summary.typeStats[record.gachaType] = typeStats
      buckets.set(record.gachaType, [...(buckets.get(record.gachaType) ?? []), record])
    }
    buckets.forEach((items, typeId) => {
      const module: ModuleStats = {
        typeId,
        total: items.length,
        counts: {
          fiveWeapon: 0,
          fiveCharacter: 0,
          fourWeapon: 0,
          fourCharacter: 0,
          threeWeapon: 0
        },
        fiveCount: 0,
        fourCount: 0,
        threeCount: 0,
        sinceLastFive: 0,
        fiveHistory: [],
        firstTime: 0,
        lastTime: 0
      }
      let gap = 0
      for (const record of items) {
        gap += 1
        if (!module.firstTime || record.recordTime < module.firstTime)
          module.firstTime = record.recordTime
        if (record.recordTime > module.lastTime) module.lastTime = record.recordTime
        const weapon = isWeapon(record.itemType)
        if (record.rankType === 5) {
          module.fiveCount += 1
          if (weapon) module.counts.fiveWeapon += 1
          else module.counts.fiveCharacter += 1
          const image = weapon
            ? (weaponImages.get(record.name) ?? characterImages.get(record.name))
            : (characterImages.get(record.name) ?? weaponImages.get(record.name))
          module.fiveHistory.push({
            name: record.name,
            itemType: record.itemType,
            avatar: image,
            gap,
            time: text(record.extra.timeText) || timeText(record.recordTime),
            timeNum: record.recordTime,
            recordId: record.recordId,
            gachaType: record.gachaType,
            poolName: record.poolName,
            manualObjectId: text(record.extra.manualObjectId),
            ...(typeof record.extra.isNonLimited === 'boolean'
              ? { isNonLimited: record.extra.isNonLimited }
              : {})
          })
          gap = 0
        } else if (record.rankType === 4) {
          module.fourCount += 1
          if (weapon) module.counts.fourWeapon += 1
          else module.counts.fourCharacter += 1
        } else if (record.rankType === 3) {
          module.threeCount += 1
          if (weapon) module.counts.threeWeapon += 1
        }
      }
      module.sinceLastFive = gap
      summary.modules[typeId] = module
    })
    return summary
  }

  createManual(input: ManualRecordPayload): {
    affected: number
    total: number
    recordId: string
    manualObjectId: string
  } {
    this.validateManual(input)
    const existing = this.database.getRecords(input.uid)
    const oldest = existing[0]?.recordTime ?? 0
    let end = this.resolveManualEnd(
      input.date,
      oldest ? oldest - 1000 : Date.now() - 30 * 86_400_000
    )
    if (oldest && end >= oldest) end = oldest - 1000
    const objectId = manualId()
    const rows = this.buildManualRows(input, objectId, end)
    this.database.replaceRows(input.uid, [], rows)
    return {
      affected: rows.length,
      total: this.database.countRecords(input.uid),
      recordId: rows.at(-1)!.recordId,
      manualObjectId: objectId
    }
  }

  updateManual(
    target: ManualRecordTarget,
    input: ManualRecordPayload
  ): { affected: number; total: number; recordId: string; manualObjectId: string } {
    this.validateManual(input)
    const { segment, targetRow } = this.resolveSegment(target)
    const objectId =
      text(target.manualObjectId) || text(targetRow.extra.manualObjectId) || manualId()
    const rows = this.buildManualRows(
      input,
      objectId,
      this.resolveManualEnd(input.date, targetRow.recordTime)
    )
    this.database.replaceRows(
      target.uid,
      segment.map((row) => row.recordId),
      rows
    )
    return {
      affected: segment.length + rows.length,
      total: this.database.countRecords(target.uid),
      recordId: rows.at(-1)!.recordId,
      manualObjectId: objectId
    }
  }

  deleteManual(target: ManualRecordTarget): {
    affected: number
    total: number
    recordId: string
    manualObjectId: string
  } {
    const { segment, targetRow } = this.resolveSegment(target)
    this.database.replaceRows(
      target.uid,
      segment.map((row) => row.recordId),
      []
    )
    return {
      affected: segment.length,
      total: this.database.countRecords(target.uid),
      recordId: targetRow.recordId,
      manualObjectId: text(targetRow.extra.manualObjectId)
    }
  }

  private validateManual(input: ManualRecordPayload): void {
    if (!text(input.uid)) throw new Error('uid is required')
    if (!text(input.gachaType)) throw new Error('pool is required')
    if (!text(input.name)) throw new Error('highest rarity name is required')
    if (!Number.isInteger(input.pulls) || input.pulls <= 0 || input.pulls > 1000)
      throw new Error('pulls must be between 1 and 1000')
  }

  private resolveManualEnd(date: string | undefined, fallback: number): number {
    if (!date) return fallback
    const parsed = Date.parse(`${date}T12:00:00`)
    return Number.isNaN(parsed) ? fallback : parsed
  }

  private buildManualRows(
    input: ManualRecordPayload,
    objectId: string,
    end: number
  ): FetchedRecord[] {
    const itemType = normalizeItemType(input.itemType)
    const secondary = (input.secondaryItems ?? [])
      .filter((row) => text(row.name))
      .map((row) => ({
        name: text(row.name),
        itemType: normalizeItemType(row.itemType || itemType)
      }))
    const count = Math.min(input.pulls - 1, secondary.length || Math.floor(input.pulls / 10))
    while (secondary.length < count) secondary.push({ name: `自动生成4星${itemType}`, itemType })
    const available = Array.from({ length: Math.max(0, input.pulls - 1) }, (_, index) => index + 1)
    for (let index = available.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1))
      ;[available[index], available[other]] = [available[other], available[index]]
    }
    const secondaryPositions = available.slice(0, count).sort((a, b) => a - b)
    const byPosition = new Map(
      secondaryPositions.map((position, index) => [position, secondary[index]])
    )
    return Array.from({ length: input.pulls }, (_, index) => {
      const position = index + 1
      const highest = position === input.pulls
      const middle = byPosition.get(position)
      const timestamp = end - (input.pulls - position) * 60_000
      const rank = highest ? 5 : middle ? 4 : 3
      const name = highest ? text(input.name) : (middle?.name ?? `自动生成3星${itemType}`)
      const rowType = highest ? itemType : (middle?.itemType ?? itemType)
      const extra: Record<string, unknown> = {
        manualGenerated: true,
        manualObjectId: objectId,
        manualPosition: position,
        manualPulls: input.pulls,
        timeText: timeText(timestamp),
        isHighest: highest
      }
      if (input.poolName) extra.poolName = input.poolName
      if (highest && typeof input.isNonLimited === 'boolean')
        extra.isNonLimited = input.isNonLimited
      return {
        recordId: `${objectId}|${String(position).padStart(4, '0')}`,
        recordTime: timestamp,
        name,
        itemType: rowType,
        rankType: rank,
        gachaType: text(input.gachaType),
        poolId: '',
        poolName: text(input.poolName),
        extra
      }
    })
  }

  private resolveSegment(target: ManualRecordTarget): {
    segment: StoredRecord[]
    targetRow: StoredRecord
  } {
    const rows = this.database
      .getRecords(target.uid)
      .filter((row) => row.gachaType === target.gachaType)
    const index = rows.findIndex((row) => row.recordId === target.recordId)
    if (index < 0) throw new Error('gacha record not found')
    const targetRow = rows[index]
    const objectId = text(target.manualObjectId) || text(targetRow.extra.manualObjectId)
    if (objectId) {
      const segment = rows.filter((row) => text(row.extra.manualObjectId) === objectId)
      if (segment.length) return { segment, targetRow }
    }
    const gap = Math.max(1, target.gap || 1)
    return { segment: rows.slice(Math.max(0, index - gap + 1), index + 1), targetRow }
  }
}

export { fetchType, mapRawRecords }
