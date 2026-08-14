import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchType, mapRawRecords, parseTimeToMs } from './gacha'

afterEach(() => vi.unstubAllGlobals())

describe('GF2 gacha adapter', () => {
  it('normalizes seconds, milliseconds and API record aliases', () => {
    expect(parseTimeToMs(1_786_389_551)).toBe(1_786_389_551_000)
    expect(parseTimeToMs(1_786_389_551_000)).toBe(1_786_389_551_000)
    const mapped = mapRawRecords(
      [
        {
          item: 'old',
          item_id: '1071',
          time: '2026-01-01 00:00:00',
          gacha_timestamp: 1_786_389_551
        }
      ],
      '3',
      new Map([['1071', { name: '角色 A', type: 10, rank: 5 }]])
    )
    expect(mapped[0]).toMatchObject({
      recordId: '1786389551000|3|001',
      name: '角色 A',
      itemType: '角色',
      rankType: 5
    })
  })

  it('accepts record_list/Next and stops incremental fetching on overlap', async () => {
    const request = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        code: 0,
        data: { record_list: [{ item_id: '1', gacha_timestamp: 100 }], Next: 'next-page' }
      })
    })
    vi.stubGlobal('fetch', request)
    const events: Record<string, unknown>[] = []
    const records = await fetchType(
      'token',
      '3',
      new Map([['1', { name: 'A', type: 10, rank: 5 }]]),
      'incremental',
      100_000,
      (event) => events.push(event)
    )
    expect(records).toEqual([])
    expect(request).toHaveBeenCalledTimes(1)
    expect(events.some((event) => event.event === 'stopOnOverlap')).toBe(true)
  })
})
