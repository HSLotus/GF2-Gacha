import { cpSync, existsSync, mkdirSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'

const MIGRATION_MARKER = '.legacy-data-migrated'
const MANAGED_ENTRIES = [
  'gf2-gacha.sqlite',
  'gf2-gacha.sqlite-shm',
  'gf2-gacha.sqlite-wal',
  'catalog-images',
  '.http-mitm-proxy'
]

interface StorageLocationOptions {
  isPackaged: boolean
  executablePath: string
  workingDirectory: string
  portableDirectory?: string
}

export const resolveStorageDirectory = (options: StorageLocationOptions): string => {
  const applicationDirectory = options.portableDirectory
    ? resolve(options.portableDirectory)
    : options.isPackaged
      ? dirname(resolve(options.executablePath))
      : resolve(options.workingDirectory)
  return join(applicationDirectory, 'data')
}

export const prepareStorageDirectory = (
  storageDirectory: string,
  legacyUserDataDirectory: string
): void => {
  const target = resolve(storageDirectory)
  const legacy = resolve(legacyUserDataDirectory)
  mkdirSync(target, { recursive: true })
  mkdirSync(join(target, 'session'), { recursive: true })
  const marker = join(target, MIGRATION_MARKER)
  if (target === legacy || existsSync(marker)) return

  for (const entry of MANAGED_ENTRIES) {
    const source = join(legacy, entry)
    const destination = join(target, entry)
    if (!existsSync(source) || existsSync(destination)) continue
    cpSync(source, destination, { recursive: true, force: false, errorOnExist: false })
  }
  writeFileSync(marker, new Date().toISOString(), 'utf8')
}
