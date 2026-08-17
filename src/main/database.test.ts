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
      date: '2026-08-01'
    })
    expect(created.affected).toBe(12)
    const summary = service.getSummary('123456')
    expect(summary.total).toBe(12)
    expect(summary.modules['3'].fiveCount).toBe(1)
    expect(summary.modules['3'].fourCount).toBe(0)
    expect(summary.modules['3'].threeCount).toBe(11)
    expect(summary.modules['3'].fiveHistory[0].gap).toBe(12)
    expect(db.getRecords('123456').at(-1)?.extra).not.toHaveProperty('isNonLimited')
    expect(db.getCheckpoints('123456').times['3'] ?? 0).toBe(0)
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

  it('places a dated manual segment after earlier records without moving fetch checkpoints', () => {
    const db = new Gf2Database(':memory:')
    const service = new GachaService(db)
    const fetchedTime = Date.parse('2026-08-17T20:00:00')
    db.mergeRecords('123456', [
      {
        recordId: 'fetched-latest',
        recordTime: fetchedTime,
        name: '已抓取角色',
        itemType: '角色',
        rankType: 5,
        gachaType: '3',
        poolId: '',
        poolName: '角色池',
        extra: {}
      }
    ])

    service.createManual({
      uid: '123456',
      gachaType: '3',
      poolName: '角色池',
      name: '当天补录角色',
      itemType: '角色',
      pulls: 1,
      date: '2026-08-17'
    })
    service.createManual({
      uid: '123456',
      gachaType: '3',
      poolName: '角色池',
      name: '未填写日期角色',
      itemType: '角色',
      pulls: 1
    })

    const history = service.getSummary('123456').modules['3'].fiveHistory
    expect(history[0]?.name).toBe('未填写日期角色')
    expect(history.at(-1)?.name).toBe('当天补录角色')
    expect(history.at(-1)?.timeNum).toBeGreaterThan(fetchedTime)
    expect(db.getCheckpoints('123456')).toEqual({
      ids: { '3': 'fetched-latest' },
      times: { '3': fetchedTime }
    })
    db.close()
  })

  it('only accepts configured items when manually recording the standard pool', () => {
    const db = new Gf2Database(':memory:')
    const service = new GachaService(db)
    db.saveStandardPool({ characters: ['常驻角色'], weapons: ['常驻武器'] })

    expect(() =>
      service.createManual({
        uid: '123456',
        gachaType: '1',
        name: '限定角色',
        itemType: '角色',
        pulls: 1
      })
    ).toThrow('standard pool item is not configured')
    expect(
      service.createManual({
        uid: '123456',
        gachaType: '1',
        name: '常驻武器',
        itemType: '武器',
        pulls: 1
      }).affected
    ).toBe(1)
    db.close()
  })

  it('reports five-star records that cannot be matched to the local catalog', () => {
    const db = new Gf2Database(':memory:')
    db.replaceCatalog(
      [
        {
          id: 'character-1',
          name: '已收录角色',
          pic: 'gf2-image://catalog/character-1.webp',
          attribute: 0,
          role: 0,
          team: 0
        }
      ],
      [],
      Date.now()
    )
    db.mergeRecords('123456', [
      {
        recordId: 'matched',
        recordTime: 1,
        name: '已收录角色',
        itemType: '角色',
        rankType: 5,
        gachaType: '3',
        poolId: '',
        poolName: '角色池',
        extra: {}
      },
      {
        recordId: 'missing',
        recordTime: 2,
        name: '新角色',
        itemType: '角色',
        rankType: 5,
        gachaType: '3',
        poolId: '',
        poolName: '角色池',
        extra: {}
      }
    ])

    const summary = new GachaService(db).getSummary('123456')
    expect(summary.missingCatalogItems).toEqual([{ name: '新角色', itemType: 'character' }])
    expect(summary.modules['3'].fiveHistory[0]?.avatar).toBe('gf2-image://catalog/character-1.webp')
    expect(summary.modules['3'].fiveHistory[1]?.avatar).toBeUndefined()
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
