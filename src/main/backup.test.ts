import { describe, expect, it } from 'vitest'
import { validateBackup } from './backup'

describe('backup validation', () => {
  it('rejects unrelated and future backups', () => {
    expect(() => validateBackup({ schema: 'other', version: 1 })).toThrow('不是 GF2')
    expect(() => validateBackup({ schema: 'gf2-gacha-backup', version: 2 })).toThrow(
      '不支持的备份版本'
    )
  })
  it('normalizes a valid v1 backup', () => {
    const backup = validateBackup({
      schema: 'gf2-gacha-backup',
      version: 1,
      exportedAt: '2026-08-14T00:00:00Z',
      source: 'test',
      accounts: [{ uid: '1', lastUpdated: 1 }],
      records: [],
      settings: { nonLimitedCharacters: ['A', 'A'], nonLimitedWeapons: ['W'] }
    })
    expect(backup.settings.nonLimitedCharacters).toEqual(['A'])
  })
})
