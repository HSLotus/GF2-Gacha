import { app, BrowserWindow, dialog, protocol, shell } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { readFile } from 'fs/promises'
import { join } from 'path'

import icon from '../../resources/icon.png?asset'
import { CatalogService, localImageFileName } from './catalog'
import { Gf2Database } from './database'
import { GachaService } from './gacha'
import { registerIpc } from './ipc'
import { prepareStorageDirectory, resolveStorageDirectory } from './storage'

let mainWindow: BrowserWindow | null = null
let database: Gf2Database | null = null
let disposeIpc: (() => Promise<void>) | null = null
let shutdownReady = false
let storageError = ''

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gf2-image',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  }
])

const legacyUserDataDirectory = app.getPath('userData')
const storageDirectory = resolveStorageDirectory({
  isPackaged: app.isPackaged,
  executablePath: app.getPath('exe'),
  workingDirectory: process.cwd(),
  portableDirectory: process.env.PORTABLE_EXECUTABLE_DIR
})
try {
  prepareStorageDirectory(storageDirectory, legacyUserDataDirectory)
  app.setPath('userData', storageDirectory)
  app.setPath('sessionData', join(storageDirectory, 'session'))
} catch (error) {
  storageError = error instanceof Error ? error.message : String(error)
}

const registerCatalogImageProtocol = (imageDirectory: string): void => {
  protocol.handle('gf2-image', async (request) => {
    const fileName = localImageFileName(request.url)
    if (!fileName) return new Response('Not found', { status: 404 })
    try {
      const content = await readFile(join(imageDirectory, fileName))
      const extension = fileName.split('.').at(-1)?.toLowerCase()
      const contentTypes: Record<string, string> = {
        avif: 'image/avif',
        gif: 'image/gif',
        jpg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp'
      }
      return new Response(content, {
        headers: {
          'Content-Type': contentTypes[extension ?? ''] ?? 'application/octet-stream',
          'Cache-Control': 'public, max-age=86400'
        }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

const createWindow = (): void => {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f3f5ef',
    ...(process.platform === 'win32' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL)
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  if (storageError) {
    dialog.showErrorBox(
      '无法初始化应用数据目录',
      `无法在程序所在目录创建 data 文件夹。请将应用移动到可写目录后重试。\n\n${storageError}`
    )
    app.quit()
    return
  }
  electronApp.setAppUserModelId('com.mixed.gf2gacha')
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
  const imageDirectory = join(storageDirectory, 'catalog-images')
  registerCatalogImageProtocol(imageDirectory)
  database = new Gf2Database(join(storageDirectory, 'gf2-gacha.sqlite'))
  const catalog = new CatalogService(database, imageDirectory)
  const gacha = new GachaService(database)
  disposeIpc = registerIpc(
    () => mainWindow,
    database,
    catalog,
    gacha,
    join(storageDirectory, '.http-mitm-proxy')
  )
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', (event) => {
  if (shutdownReady) return
  event.preventDefault()
  const dispose = disposeIpc
  disposeIpc = null
  void (dispose?.() ?? Promise.resolve()).finally(() => {
    shutdownReady = true
    app.quit()
  })
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
app.on('quit', () => {
  database?.close()
  database = null
})
