import { describe, expect, it } from 'vitest'
import { Gf2Database } from './database'
import { GachaService } from './gacha'

describe('SQLite data service', () => {
  it('stores manual segments, rebuilds checkpoints and summarizes multiple rarities', () => {
    const db = new Gf2Database(':memory:')
    const service = new GachaService(db)
    const created = service.createManual({
      uid: '123456',
      gachaType: '3',
      poolName: '角色池',
      name: '克罗丽科',
      itemType: '角色',
      pulls: 12,
      date: '2026-08-01',
      isNonLimited: false
    })
    expect(created.affected).toBe(12)
    const summary = service.getSummary('123456')
    expect(summary.total).toBe(12)
    expect(summary.modules['3'].fiveCount).toBe(1)
    expect(summary.modules['3'].fiveHistory[0].gap).toBe(12)
    expect(db.getCheckpoints('123456').times['3']).toBeGreaterThan(0)
    service.deleteManual({
      uid: '123456',
      gachaType: '3',
      recordId: created.recordId,
      manualObjectId: created.manualObjectId,
      gap: 12
    })
    expect(db.countRecords('123456')).toBe(0)
    db.close()
  })

  it('exports no token and safely skips duplicate records on import', () => {
    const source = new Gf2Database(':memory:')
    source.saveAuth('secret-token', '10001')
    new GachaService(source).createManual({
      uid: '10001',
      gachaType: '4',
      name: '武器 A',
      itemType: '武器',
      pulls: 2
    })
    source.saveStandardPool({ characters: ['角色 A'], weapons: ['武器 A'] })
    const backup = source.exportBackup()
    expect(JSON.stringify(backup)).not.toContain('secret-token')
    const target = new Gf2Database(':memory:')
    expect(target.importBackup(backup)).toMatchObject({ inserted: 2, skipped: 0, accounts: 1 })
    expect(target.importBackup(backup)).toMatchObject({ inserted: 0, skipped: 2, accounts: 1 })
    expect(target.getStandardPool()).toEqual({ characters: ['角色 A'], weapons: ['武器 A'] })
    source.close()
    target.close()
  })
})
