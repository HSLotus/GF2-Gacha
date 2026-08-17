import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { prepareStorageDirectory, resolveStorageDirectory } from './storage'

describe('application-local storage', () => {
  it('places packaged, portable and development data beside the corresponding application', () => {
    expect(
      resolveStorageDirectory({
        isPackaged: true,
        executablePath: join('C:', 'Apps', 'GF2', 'gf2-gacha.exe'),
        workingDirectory: join('C:', 'source')
      })
    ).toBe(join(resolve(join('C:', 'Apps', 'GF2')), 'data'))
    expect(
      resolveStorageDirectory({
        isPackaged: true,
        executablePath: join('C:', 'Temp', 'portable-extracted', 'gf2-gacha.exe'),
        workingDirectory: join('C:', 'source'),
        portableDirectory: join('D:', 'Tools', 'GF2')
      })
    ).toBe(join(resolve(join('D:', 'Tools', 'GF2')), 'data'))
    expect(
      resolveStorageDirectory({
        isPackaged: false,
        executablePath: join('C:', 'Electron', 'electron.exe'),
        workingDirectory: join('E:', 'Project', 'GF2-Gacha')
      })
    ).toBe(join(resolve(join('E:', 'Project', 'GF2-Gacha')), 'data'))
  })

  it('copies legacy managed data once without overwriting new local data', () => {
    const root = mkdtempSync(join(tmpdir(), 'gf2-storage-'))
    const legacy = join(root, 'legacy')
    const target = join(root, 'application', 'data')
    mkdirSync(join(legacy, 'catalog-images'), { recursive: true })
    writeFileSync(join(legacy, 'gf2-gacha.sqlite'), 'legacy-database')
    writeFileSync(join(legacy, 'catalog-images', 'image.webp'), 'legacy-image')
    try {
      prepareStorageDirectory(target, legacy)
      expect(readFileSync(join(target, 'gf2-gacha.sqlite'), 'utf8')).toBe('legacy-database')
      expect(readFileSync(join(target, 'catalog-images', 'image.webp'), 'utf8')).toBe(
        'legacy-image'
      )
      expect(existsSync(join(target, 'session'))).toBe(true)

      writeFileSync(join(target, 'gf2-gacha.sqlite'), 'new-database')
      writeFileSync(join(legacy, 'gf2-gacha.sqlite'), 'changed-legacy-database')
      prepareStorageDirectory(target, legacy)
      expect(readFileSync(join(target, 'gf2-gacha.sqlite'), 'utf8')).toBe('new-database')
    } finally {
      rmSync(dirname(legacy), { recursive: true, force: true })
    }
  })
})
