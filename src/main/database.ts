import { mkdirSync } from 'fs'
import { dirname } from 'path'
import { DatabaseSync } from 'node:sqlite'

import type {
  BackupRecord,
  CatalogCharacter,
  CatalogView,
  CatalogWeapon,
  GachaAuthView,
  GachaUIDItem,
  Gf2Backup,
  ImportResult,
  StandardPoolConfig
} from '../shared/types'

export interface StoredRecord {
  uid: string
  recordId: string
  recordTime: number
  name: string
  itemType: string
  rankType: number
  gachaType: string
  poolId: string
  poolName: string
  extra: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

const asString = (value: unknown): string => String(value ?? '').trim()
const asNumber = (value: unknown): number => Number(value ?? 0) || 0
const parseExtra = (value: unknown): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(String(value || '{}')) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

export class Gf2Database {
  private readonly db: DatabaseSync
  private transactionDepth = 0

  constructor(filePath: string) {
    if (filePath !== ':memory:') mkdirSync(dirname(filePath), { recursive: true })
    this.db = new DatabaseSync(filePath)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
    this.migrate()
  }

  close(): void {
    this.db.close()
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS gacha_auth (
        game_key TEXT PRIMARY KEY,
        token TEXT NOT NULL DEFAULT '',
        uid TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS gacha_accounts (
        uid TEXT PRIMARY KEY,
        last_updated INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS gacha_records (
        uid TEXT NOT NULL,
        record_id TEXT NOT NULL,
        record_time INTEGER NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        item_type TEXT NOT NULL DEFAULT '',
        rank_type INTEGER NOT NULL DEFAULT 0,
        gacha_type TEXT NOT NULL DEFAULT '',
        pool_id TEXT NOT NULL DEFAULT '',
        pool_name TEXT NOT NULL DEFAULT '',
        extra_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(uid, record_id),
        FOREIGN KEY(uid) REFERENCES gacha_accounts(uid) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_gacha_records_uid_time
        ON gacha_records(uid, record_time, record_id);
      CREATE INDEX IF NOT EXISTS idx_gacha_records_uid_type
        ON gacha_records(uid, gacha_type, record_time);
      CREATE TABLE IF NOT EXISTS gacha_checkpoints (
        uid TEXT NOT NULL,
        gacha_type TEXT NOT NULL,
        last_record_id TEXT NOT NULL DEFAULT '',
        last_record_time INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(uid, gacha_type),
        FOREIGN KEY(uid) REFERENCES gacha_accounts(uid) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS catalog_characters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        pic TEXT NOT NULL DEFAULT '',
        attribute INTEGER NOT NULL DEFAULT 0,
        role INTEGER NOT NULL DEFAULT 0,
        team INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_catalog_characters_name ON catalog_characters(name);
      CREATE TABLE IF NOT EXISTS catalog_weapons (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        pic TEXT NOT NULL DEFAULT '',
        rarity INTEGER NOT NULL DEFAULT 0,
        weapon_type INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_catalog_weapons_name ON catalog_weapons(name);
      CREATE TABLE IF NOT EXISTS standard_pool_items (
        kind TEXT NOT NULL CHECK(kind IN ('character', 'weapon')),
        name TEXT NOT NULL,
        PRIMARY KEY(kind, name)
      );
    `)
    this.setMeta('schema_version', '1')
  }

  getMeta(key: string): string {
    const row = this.db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as
      { value?: string } | undefined
    return asString(row?.value)
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
      )
      .run(key, String(value))
  }

  getAuth(): GachaAuthView {
    const row = this.db
      .prepare("SELECT token, uid, updated_at FROM gacha_auth WHERE game_key='girlfrontline'")
      .get() as { token?: string; uid?: string; updated_at?: number } | undefined
    return {
      token: asString(row?.token),
      uid: asString(row?.uid),
      updatedAt: asNumber(row?.updated_at)
    }
  }

  saveAuth(token?: string, uid?: string): GachaAuthView {
    const current = this.getAuth()
    const nextToken = asString(token) || current.token
    const nextUid = asString(uid) || current.uid
    const updatedAt = Date.now()
    this.db
      .prepare(
        `
      INSERT INTO gacha_auth(game_key, token, uid, updated_at) VALUES('girlfrontline', ?, ?, ?)
      ON CONFLICT(game_key) DO UPDATE SET token=excluded.token, uid=excluded.uid, updated_at=excluded.updated_at
    `
      )
      .run(nextToken, nextUid, updatedAt)
    return { token: nextToken, uid: nextUid, updatedAt }
  }

  listUIDs(): GachaUIDItem[] {
    return (
      this.db
        .prepare('SELECT uid, last_updated FROM gacha_accounts ORDER BY last_updated DESC, uid')
        .all() as Array<Record<string, unknown>>
    ).map((row) => ({ uid: asString(row.uid), lastUpdated: asNumber(row.last_updated) }))
  }

  getCheckpoints(uid: string): { ids: Record<string, string>; times: Record<string, number> } {
    const ids: Record<string, string> = {}
    const times: Record<string, number> = {}
    for (const row of this.db
      .prepare(
        'SELECT gacha_type, last_record_id, last_record_time FROM gacha_checkpoints WHERE uid=?'
      )
      .all(uid) as Array<Record<string, unknown>>) {
      const type = asString(row.gacha_type)
      ids[type] = asString(row.last_record_id)
      times[type] = asNumber(row.last_record_time)
    }
    return { ids, times }
  }

  getRecords(uid: string): StoredRecord[] {
    const rows = this.db
      .prepare(
        `
      SELECT uid, record_id, record_time, name, item_type, rank_type, gacha_type,
             pool_id, pool_name, extra_json, created_at, updated_at
      FROM gacha_records WHERE uid=? ORDER BY record_time ASC, record_id ASC
    `
      )
      .all(uid) as Array<Record<string, unknown>>
    return rows.map((row) => ({
      uid: asString(row.uid),
      recordId: asString(row.record_id),
      recordTime: asNumber(row.record_time),
      name: asString(row.name),
      itemType: asString(row.item_type),
      rankType: asNumber(row.rank_type),
      gachaType: asString(row.gacha_type),
      poolId: asString(row.pool_id),
      poolName: asString(row.pool_name),
      extra: parseExtra(row.extra_json),
      createdAt: asNumber(row.created_at),
      updatedAt: asNumber(row.updated_at)
    }))
  }

  repairRecordMetadata(
    uid: string,
    resolve: (itemId: string) => { name: string; itemType: string; rankType: number } | undefined
  ): void {
    const update = this.db.prepare(
      'UPDATE gacha_records SET name=?, item_type=?, rank_type=?, updated_at=? WHERE uid=? AND record_id=?'
    )
    this.transaction(() => {
      for (const row of this.getRecords(uid)) {
        if (row.rankType > 0) continue
        const metadata = resolve(asString(row.extra.itemId))
        if (metadata && metadata.rankType > 0)
          update.run(
            metadata.name || row.name,
            metadata.itemType,
            metadata.rankType,
            Date.now(),
            uid,
            row.recordId
          )
      }
    })
  }

  mergeRecords(
    uidInput: string,
    records: Omit<StoredRecord, 'uid' | 'createdAt' | 'updatedAt'>[]
  ): { added: number; total: number } {
    const uid = asString(uidInput) || 'unknown'
    const now = Date.now()
    let added = 0
    this.transaction(() => {
      this.db
        .prepare(
          'INSERT INTO gacha_accounts(uid,last_updated) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET last_updated=excluded.last_updated'
        )
        .run(uid, now)
      const insert = this.db.prepare(`
        INSERT OR IGNORE INTO gacha_records(
          uid,record_id,record_time,name,item_type,rank_type,gacha_type,pool_id,pool_name,extra_json,created_at,updated_at
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
      `)
      for (const record of records) {
        const result = insert.run(
          uid,
          record.recordId,
          record.recordTime,
          record.name,
          record.itemType,
          record.rankType,
          record.gachaType,
          record.poolId,
          record.poolName,
          JSON.stringify(record.extra),
          now,
          now
        )
        added += Number(result.changes)
      }
      this.rebuildCheckpoints(uid)
    })
    return { added, total: this.countRecords(uid) }
  }

  replaceRows(
    uid: string,
    deleteRecordIds: string[],
    insertRows: Omit<StoredRecord, 'uid' | 'createdAt' | 'updatedAt'>[]
  ): void {
    const now = Date.now()
    this.transaction(() => {
      this.db
        .prepare(
          'INSERT INTO gacha_accounts(uid,last_updated) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET last_updated=excluded.last_updated'
        )
        .run(uid, now)
      const remove = this.db.prepare('DELETE FROM gacha_records WHERE uid=? AND record_id=?')
      deleteRecordIds.forEach((id) => remove.run(uid, id))
      const insert = this.db.prepare(`INSERT INTO gacha_records(
        uid,record_id,record_time,name,item_type,rank_type,gacha_type,pool_id,pool_name,extra_json,created_at,updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      for (const row of insertRows) {
        insert.run(
          uid,
          row.recordId,
          row.recordTime,
          row.name,
          row.itemType,
          row.rankType,
          row.gachaType,
          row.poolId,
          row.poolName,
          JSON.stringify(row.extra),
          now,
          now
        )
      }
      this.db.prepare('UPDATE gacha_accounts SET last_updated=? WHERE uid=?').run(now, uid)
      this.rebuildCheckpoints(uid)
    })
  }

  countRecords(uid: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) count FROM gacha_records WHERE uid=?')
      .get(uid) as { count?: number }
    return asNumber(row.count)
  }

  rebuildCheckpoints(uid: string): void {
    this.db.prepare('DELETE FROM gacha_checkpoints WHERE uid=?').run(uid)
    const rows = this.db
      .prepare(
        `
      SELECT gacha_type, record_id, record_time, extra_json FROM gacha_records
      WHERE uid=? ORDER BY record_time ASC, record_id ASC
    `
      )
      .all(uid) as Array<Record<string, unknown>>
    const latest = new Map<string, { id: string; time: number }>()
    rows.forEach((row) => {
      if (parseExtra(row.extra_json).manualGenerated === true) return
      latest.set(asString(row.gacha_type), {
        id: asString(row.record_id),
        time: asNumber(row.record_time)
      })
    })
    const insert = this.db.prepare(
      'INSERT INTO gacha_checkpoints(uid,gacha_type,last_record_id,last_record_time) VALUES(?,?,?,?)'
    )
    latest.forEach((value, type) => insert.run(uid, type, value.id, value.time))
  }

  getCatalog(): CatalogView {
    const characters = (
      this.db
        .prepare('SELECT id,name,pic,attribute,role,team FROM catalog_characters ORDER BY name')
        .all() as Array<Record<string, unknown>>
    ).map((row): CatalogCharacter => ({
      id: asString(row.id),
      name: asString(row.name),
      pic: asString(row.pic),
      attribute: asNumber(row.attribute),
      role: asNumber(row.role),
      team: asNumber(row.team)
    }))
    const weapons = (
      this.db
        .prepare('SELECT id,name,pic,rarity,weapon_type FROM catalog_weapons ORDER BY name')
        .all() as Array<Record<string, unknown>>
    ).map((row): CatalogWeapon => ({
      id: asString(row.id),
      name: asString(row.name),
      pic: asString(row.pic),
      rarity: asNumber(row.rarity),
      type: asNumber(row.weapon_type)
    }))
    return {
      characters,
      weapons,
      updatedAt: asNumber(this.getMeta('catalog_updated_at')),
      imageFailureCount: asNumber(this.getMeta('catalog_image_failure_count'))
    }
  }

  replaceCatalog(
    characters: CatalogCharacter[],
    weapons: CatalogWeapon[],
    updatedAt: number,
    imageFailureCount = 0
  ): void {
    this.transaction(() => {
      this.db.exec('DELETE FROM catalog_characters; DELETE FROM catalog_weapons;')
      const addCharacter = this.db.prepare(
        'INSERT INTO catalog_characters(id,name,pic,attribute,role,team) VALUES(?,?,?,?,?,?)'
      )
      characters.forEach((row) =>
        addCharacter.run(row.id, row.name, row.pic, row.attribute, row.role, row.team)
      )
      const addWeapon = this.db.prepare(
        'INSERT INTO catalog_weapons(id,name,pic,rarity,weapon_type) VALUES(?,?,?,?,?)'
      )
      weapons.forEach((row) => addWeapon.run(row.id, row.name, row.pic, row.rarity, row.type))
      this.setMeta('catalog_updated_at', String(updatedAt))
      this.setMeta('catalog_image_failure_count', String(imageFailureCount))
    })
  }

  getStandardPool(): StandardPoolConfig {
    const rows = this.db
      .prepare('SELECT kind,name FROM standard_pool_items ORDER BY name')
      .all() as Array<Record<string, unknown>>
    return {
      characters: rows.filter((row) => row.kind === 'character').map((row) => asString(row.name)),
      weapons: rows.filter((row) => row.kind === 'weapon').map((row) => asString(row.name))
    }
  }

  saveStandardPool(config: StandardPoolConfig): StandardPoolConfig {
    const normalized: StandardPoolConfig = {
      characters: [...new Set(config.characters.map(asString).filter(Boolean))],
      weapons: [...new Set(config.weapons.map(asString).filter(Boolean))]
    }
    this.transaction(() => {
      this.db.exec('DELETE FROM standard_pool_items')
      const insert = this.db.prepare('INSERT INTO standard_pool_items(kind,name) VALUES(?,?)')
      normalized.characters.forEach((name) => insert.run('character', name))
      normalized.weapons.forEach((name) => insert.run('weapon', name))
    })
    return normalized
  }

  exportBackup(source = 'gf2-gacha'): Gf2Backup {
    const accounts = this.listUIDs().map((row) => ({ uid: row.uid, lastUpdated: row.lastUpdated }))
    const records: BackupRecord[] = accounts.flatMap((account) =>
      this.getRecords(account.uid).map((row) => ({ ...row }))
    )
    const pool = this.getStandardPool()
    return {
      schema: 'gf2-gacha-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      source,
      accounts,
      records,
      settings: { nonLimitedCharacters: pool.characters, nonLimitedWeapons: pool.weapons }
    }
  }

  importBackup(backup: Gf2Backup): ImportResult {
    let inserted = 0
    let skipped = 0
    const uids = new Set<string>()
    this.transaction(() => {
      const ensureAccount = this.db.prepare(
        'INSERT OR IGNORE INTO gacha_accounts(uid,last_updated) VALUES(?,?)'
      )
      backup.accounts.forEach((account) => {
        uids.add(account.uid)
        ensureAccount.run(account.uid, account.lastUpdated)
      })
      const insert = this.db.prepare(`INSERT OR IGNORE INTO gacha_records(
        uid,record_id,record_time,name,item_type,rank_type,gacha_type,pool_id,pool_name,extra_json,created_at,updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      for (const row of backup.records) {
        uids.add(row.uid)
        ensureAccount.run(row.uid, row.updatedAt || Date.now())
        const result = insert.run(
          row.uid,
          row.recordId,
          row.recordTime,
          row.name,
          row.itemType,
          row.rankType,
          row.gachaType,
          row.poolId,
          row.poolName,
          JSON.stringify(row.extra),
          row.createdAt,
          row.updatedAt
        )
        if (Number(result.changes)) inserted += 1
        else skipped += 1
      }
      this.saveStandardPool({
        characters: backup.settings.nonLimitedCharacters,
        weapons: backup.settings.nonLimitedWeapons
      })
      uids.forEach((uid) => this.rebuildCheckpoints(uid))
    })
    return { inserted, skipped, accounts: uids.size }
  }

  private transaction<T>(operation: () => T): T {
    if (this.transactionDepth > 0) return operation()
    this.db.exec('BEGIN IMMEDIATE')
    this.transactionDepth += 1
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    } finally {
      this.transactionDepth -= 1
    }
  }
}
