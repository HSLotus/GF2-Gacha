import { readFile, stat, writeFile } from 'fs/promises'

import type { BackupRecord, Gf2Backup, ImportResult } from '../shared/types'
import { Gf2Database } from './database'

const MAX_BACKUP_SIZE = 100 * 1024 * 1024
const text = (value: unknown): string => String(value ?? '').trim()
const finite = (value: unknown): number => {
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error('备份中存在无效数字')
  return number
}
const stringArray = (value: unknown, label: string): string[] => {
  if (!Array.isArray(value)) throw new Error(`备份缺少 ${label}`)
  return [...new Set(value.map(text).filter(Boolean))]
}

export const validateBackup = (input: unknown): Gf2Backup => {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('备份文件格式无效')
  const value = input as Record<string, unknown>
  if (value.schema !== 'gf2-gacha-backup') throw new Error('不是 GF2 Gacha 备份文件')
  if (value.version !== 1) throw new Error(`不支持的备份版本：${String(value.version)}`)
  if (!Array.isArray(value.accounts) || !Array.isArray(value.records))
    throw new Error('备份缺少账户或记录数据')
  const settings = value.settings as Record<string, unknown> | undefined
  if (!settings || typeof settings !== 'object') throw new Error('备份缺少常驻池配置')
  const accounts = value.accounts.map((item) => {
    const row = item as Record<string, unknown>
    const uid = text(row.uid)
    if (!uid) throw new Error('备份账户 UID 不能为空')
    return { uid, lastUpdated: finite(row.lastUpdated) }
  })
  const records: BackupRecord[] = value.records.map((item, index) => {
    const row = item as Record<string, unknown>
    const uid = text(row.uid)
    const recordId = text(row.recordId)
    if (!uid || !recordId) throw new Error(`第 ${index + 1} 条记录缺少 UID 或记录 ID`)
    const extra =
      row.extra && typeof row.extra === 'object' && !Array.isArray(row.extra)
        ? (row.extra as Record<string, unknown>)
        : {}
    return {
      uid,
      recordId,
      recordTime: finite(row.recordTime),
      name: text(row.name),
      itemType: text(row.itemType),
      rankType: finite(row.rankType),
      gachaType: text(row.gachaType),
      poolId: text(row.poolId),
      poolName: text(row.poolName),
      extra,
      createdAt: finite(row.createdAt),
      updatedAt: finite(row.updatedAt)
    }
  })
  return {
    schema: 'gf2-gacha-backup',
    version: 1,
    exportedAt: text(value.exportedAt) || new Date().toISOString(),
    source: text(value.source) || 'unknown',
    accounts,
    records,
    settings: {
      nonLimitedCharacters: stringArray(settings.nonLimitedCharacters, '常驻角色配置'),
      nonLimitedWeapons: stringArray(settings.nonLimitedWeapons, '常驻武器配置')
    }
  }
}

export const readBackupFile = async (filePath: string): Promise<Gf2Backup> => {
  const file = await stat(filePath)
  if (file.size > MAX_BACKUP_SIZE) throw new Error('备份文件超过 100 MB，已拒绝导入')
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(filePath, 'utf8'))
  } catch {
    throw new Error('备份文件不是有效 JSON')
  }
  return validateBackup(parsed)
}

export const writeBackupFile = async (database: Gf2Database, filePath: string): Promise<void> => {
  const payload = database.exportBackup()
  await writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

export const importBackupFile = async (
  database: Gf2Database,
  filePath: string
): Promise<ImportResult> => {
  const result = database.importBackup(await readBackupFile(filePath))
  return { ...result, filePath }
}
