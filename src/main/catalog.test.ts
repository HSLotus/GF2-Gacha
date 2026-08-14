import { describe, expect, it } from 'vitest'
import { isCatalogFreshToday, mapCharacters, mapWeapons } from './catalog'

describe('catalog mapping', () => {
  it('keeps only handbook list fields and de-duplicates ids', () => {
    expect(
      mapCharacters([
        { hero_id: 1, hero_name: 'A', pic: 'a', attribute: 2, role: 3, team: 4, detail: 'ignored' },
        { hero_id: 1, hero_name: 'duplicate' }
      ])
    ).toEqual([{ id: '1', name: 'A', pic: 'a', attribute: 2, role: 3, team: 4 }])
    expect(
      mapWeapons([
        {
          weapon_id: 2,
          weapon_name: 'W',
          pic: 'w',
          weapon_rarity: 5,
          weapon_type: 1,
          base_info: 'ignored'
        }
      ])
    ).toEqual([{ id: '2', name: 'W', pic: 'w', rarity: 5, type: 1 }])
  })
  it('uses the local calendar date for daily refresh', () => {
    const now = new Date(2026, 7, 14, 20).getTime()
    expect(isCatalogFreshToday(new Date(2026, 7, 14, 1).getTime(), now)).toBe(true)
    expect(isCatalogFreshToday(new Date(2026, 7, 13, 23).getTime(), now)).toBe(false)
  })
})
