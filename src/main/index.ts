import { app, BrowserWindow, shell } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { join } from 'path'

import icon from '../../resources/icon.png?asset'
import { CatalogService } from './catalog'
import { Gf2Database } from './database'
import { GachaService } from './gacha'
import { registerIpc } from './ipc'

let mainWindow: BrowserWindow | null = null
let database: Gf2Database | null = null
let disposeIpc: (() => Promise<void>) | null = null
let shutdownReady = false

const createWindow = (): void => {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    frame: false,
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
  electronApp.setAppUserModelId('com.mixed.gf2gacha')
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
  database = new Gf2Database(join(app.getPath('userData'), 'gf2-gacha.sqlite'))
  const catalog = new CatalogService(database)
  const gacha = new GachaService(database)
  disposeIpc = registerIpc(
    () => mainWindow,
    database,
    catalog,
    gacha,
    join(app.getPath('userData'), '.http-mitm-proxy')
  )
  createWindow()
  mainWindow?.webContents.once('did-finish-load', () => {
    if (catalog.needsDailyUpdate()) {
      void catalog
        .refresh()
        .then((view) => mainWindow?.webContents.send('catalog:updated', view))
        .catch((error) =>
          mainWindow?.webContents.send(
            'catalog:update-failed',
            error instanceof Error ? error.message : '图鉴自动更新失败'
          )
        )
    }
  })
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
