export type GachaMode = 'incremental' | 'full'
export type ItemKind = 'character' | 'weapon'

export interface CatalogCharacter {
  id: string
  name: string
  pic: string
  attribute: number
  role: number
  team: number
}

export interface CatalogWeapon {
  id: string
  name: string
  pic: string
  rarity: number
  type: number
}

export interface CatalogView {
  characters: CatalogCharacter[]
  weapons: CatalogWeapon[]
  updatedAt: number
  imageFailureCount: number
}

export interface MissingCatalogItem {
  name: string
  itemType: ItemKind
}

export interface GachaAuthView {
  token: string
  uid: string
  updatedAt: number
}

export interface GachaUIDItem {
  uid: string
  lastUpdated: number
}

export interface ModuleCounts {
  fiveWeapon: number
  fiveCharacter: number
  fourWeapon: number
  fourCharacter: number
  threeWeapon: number
}

export interface FiveHistoryItem {
  name: string
  itemType: string
  avatar?: string
  gap: number
  time: string
  timeNum?: number
  recordId?: string
  gachaType?: string
  poolName?: string
  manualObjectId?: string
  isNonLimited?: boolean
}

export interface ModuleStats {
  typeId: string
  total: number
  counts: ModuleCounts
  fiveCount: number
  fourCount: number
  threeCount: number
  sinceLastFive: number
  fiveHistory: FiveHistoryItem[]
  firstTime: number
  lastTime: number
}

export interface GachaSummaryView {
  gameKey: 'girlfrontline'
  uid: string
  total: number
  byType: Record<string, number>
  byRank: Record<string, number>
  firstTime: number
  lastTime: number
  lastUpdated: number
  lastIdByType: Record<string, string>
  lastTimeByType: Record<string, number>
  typeStats: Record<string, { total: number; fiveStar: number; fourStar: number }>
  modules: Record<string, ModuleStats>
  missingCatalogItems: MissingCatalogItem[]
}

export interface ManualRecordPayload {
  uid: string
  gachaType: string
  poolName?: string
  name: string
  itemType: string
  pulls: number
  date?: string
}
export interface ManualRecordTarget {
  uid: string
  gachaType: string
  recordId: string
  manualObjectId?: string
  gap: number
}

export interface StandardPoolConfig {
  characters: string[]
  weapons: string[]
}
export interface BackupAccount {
  uid: string
  lastUpdated: number
}
export interface BackupRecord {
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
export interface Gf2Backup {
  schema: 'gf2-gacha-backup'
  version: 1
  exportedAt: string
  source: string
  accounts: BackupAccount[]
  records: BackupRecord[]
  settings: { nonLimitedCharacters: string[]; nonLimitedWeapons: string[] }
}

export interface ProgressEvent extends Record<string, unknown> {
  event: string
  timestamp?: number
}
export interface UpdateResult {
  taskId: string
}
export interface ImportResult {
  inserted: number
  skipped: number
  accounts: number
  filePath?: string
}
