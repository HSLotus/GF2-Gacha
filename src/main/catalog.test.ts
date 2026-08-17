import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { CatalogService, imageExtension, mapCharacters, mapWeapons } from './catalog'
import { Gf2Database } from './database'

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
  it('detects downloaded image formats without trusting the remote file name', () => {
    expect(imageExtension('image/webp', new Uint8Array())).toBe('.webp')
    expect(imageExtension('application/octet-stream', new Uint8Array([0xff, 0xd8, 0xff]))).toBe(
      '.jpg'
    )
  })
  it('downloads handbook images and stores only local references in SQLite', async () => {
    const imageDirectory = mkdtempSync(join(tmpdir(), 'gf2-catalog-'))
    const database = new Gf2Database(':memory:')
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/wiki/handbook')) {
        const type = Number(JSON.parse(String(init?.body)).type)
        return Response.json({
          Code: 0,
          data: {
            list:
              type === 1
                ? [{ hero_id: '1', hero_name: '角色 A', pic: 'https://cdn.test/character' }]
                : [
                    {
                      weapon_id: '2',
                      weapon_name: '武器 A',
                      pic: 'https://cdn.test/weapon'
                    }
                  ]
          }
        })
      }
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        headers: { 'Content-Type': 'image/png' }
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      const view = await new CatalogService(database, imageDirectory).refresh()
      expect(view.imageFailureCount).toBe(0)
      expect(view.characters[0].pic).toMatch(/^gf2-image:\/\/catalog\/[a-f0-9]{32}\.png$/)
      expect(view.weapons[0].pic).toMatch(/^gf2-image:\/\/catalog\/[a-f0-9]{32}\.png$/)
      expect(
        existsSync(join(imageDirectory, new URL(view.characters[0].pic).pathname.slice(1)))
      ).toBe(true)
      expect(JSON.stringify(database.getCatalog())).not.toContain('https://cdn.test')
    } finally {
      vi.unstubAllGlobals()
      database.close()
      rmSync(imageDirectory, { recursive: true, force: true })
    }
  })
})
