import { BrowserWindow, dialog, ipcMain } from 'electron'

import type {
  GachaMode,
  ManualRecordPayload,
  ManualRecordTarget,
  StandardPoolConfig
} from '../shared/types'
import { importBackupFile, writeBackupFile } from './backup'
import { CatalogService } from './catalog'
import { Gf2Database } from './database'
import { GachaService } from './gacha'
import {
  getCACertStatus,
  installCACert,
  onToken,
  setIEProxy,
  startProxy,
  stopProxy,
  unsetIEProxy
} from './gf2Proxy'

const backupName = (): string => {
  const date = new Date()
  const part = (value: number): string => String(value).padStart(2, '0')
  return `gf2-gacha-backup-${date.getFullYear()}${part(date.getMonth() + 1)}${part(date.getDate())}-${part(date.getHours())}${part(date.getMinutes())}${part(date.getSeconds())}.json`
}

export const registerIpc = (
  getWindow: () => BrowserWindow | null,
  database: Gf2Database,
  catalog: CatalogService,
  gacha: GachaService,
  sslCaDir: string
): (() => Promise<void>) => {
  const handle = <T extends unknown[]>(
    channel: string,
    listener: (event: Electron.IpcMainInvokeEvent, ...args: T) => unknown
  ): void => {
    ipcMain.handle(channel, listener)
  }
  handle('window:minimize', () => getWindow()?.minimize())
  handle('window:toggle-maximize', () => {
    const window = getWindow()
    if (!window) return false
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
    return window.isMaximized()
  })
  handle('window:close', () => getWindow()?.close())
  handle('auth:get', () => database.getAuth())
  handle('catalog:get', () => catalog.get())
  handle('catalog:refresh', (_event, force = true) => catalog.refresh(Boolean(force)))
  handle('gacha:list-uids', () => database.listUIDs())
  handle('gacha:summary', (_event, uid: string) => gacha.getSummary(String(uid || '')))
  handle('gacha:start', (_event, mode: GachaMode) =>
    gacha.startUpdate(mode === 'full' ? 'full' : 'incremental')
  )
  handle('manual:create', (_event, payload: ManualRecordPayload) => gacha.createManual(payload))
  handle('manual:update', (_event, target: ManualRecordTarget, payload: ManualRecordPayload) =>
    gacha.updateManual(target, payload)
  )
  handle('manual:delete', (_event, target: ManualRecordTarget) => gacha.deleteManual(target))
  handle('standard-pool:get', () => database.getStandardPool())
  handle('standard-pool:save', (_event, config: StandardPoolConfig) =>
    database.saveStandardPool(config)
  )

  handle('backup:export', async () => {
    const window = getWindow()
    const result = window
      ? await dialog.showSaveDialog(window, {
          title: '导出 GF2 Gacha 备份',
          defaultPath: backupName(),
          filters: [{ name: 'GF2 Gacha JSON', extensions: ['json'] }]
        })
      : await dialog.showSaveDialog({
          title: '导出 GF2 Gacha 备份',
          defaultPath: backupName(),
          filters: [{ name: 'GF2 Gacha JSON', extensions: ['json'] }]
        })
    if (result.canceled || !result.filePath) return null
    await writeBackupFile(database, result.filePath)
    return result.filePath
  })
  handle('backup:import', async () => {
    const window = getWindow()
    const options: Electron.OpenDialogOptions = {
      title: '导入 GF2 Gacha 备份',
      properties: ['openFile'],
      filters: [{ name: 'GF2 Gacha JSON', extensions: ['json'] }]
    }
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    return await importBackupFile(database, result.filePaths[0])
  })

  let captureActive = false
  const cleanupCapture = async (): Promise<void> => {
    const shouldRestoreSystemProxy = captureActive
    captureActive = false
    if (shouldRestoreSystemProxy) {
      await Promise.allSettled([stopProxy(), unsetIEProxy()])
    } else {
      await stopProxy()
    }
  }
  handle('token:start-capture', async () => {
    if (process.platform !== 'win32') throw new Error('GF2 Token 自动获取仅支持 Windows')
    const certificate = await getCACertStatus(sslCaDir)
    if (!certificate.installed) {
      throw new Error('请先完成 GF2 代理证书安装，然后重新点击抓取抽卡记录')
    }
    captureActive = true
    try {
      await setIEProxy('127.0.0.1', 8899)
      const result = await startProxy({ port: 8899, sslCaDir })
      if (!result.success) throw new Error(result.error || '启动 GF2 代理失败')
      return result
    } catch (error) {
      await cleanupCapture()
      throw error
    }
  })
  handle('token:certificate-status', () => getCACertStatus(sslCaDir))
  handle('token:open-certificate-wizard', () =>
    installCACert({ scope: 'user', interactive: true, sslCaDir })
  )
  handle('token:stop-capture', cleanupCapture)

  const offToken = onToken((token) => {
    if (!captureActive) return
    const auth = database.saveAuth(token)
    getWindow()?.webContents.send('token:captured', auth)
    void cleanupCapture()
  })
  const onProgress = (event: Record<string, unknown>): void =>
    getWindow()?.webContents.send('gacha:progress', event)
  gacha.on('progress', onProgress)

  return async () => {
    offToken()
    gacha.off('progress', onProgress)
    await cleanupCapture()
  }
}
