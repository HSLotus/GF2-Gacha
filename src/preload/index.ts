import { contextBridge, ipcRenderer } from 'electron'
import type {
  GachaMode,
  ManualRecordPayload,
  ManualRecordTarget,
  StandardPoolConfig
} from '../shared/types'

const on = <T>(channel: string, callback: (value: T) => void): (() => void) => {
  const listener = (_event: Electron.IpcRendererEvent, value: T): void => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('gf2', {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close')
  },
  auth: { get: () => ipcRenderer.invoke('auth:get') },
  token: {
    certificateStatus: () => ipcRenderer.invoke('token:certificate-status'),
    openCertificateWizard: () => ipcRenderer.invoke('token:open-certificate-wizard'),
    startCapture: () => ipcRenderer.invoke('token:start-capture'),
    stopCapture: () => ipcRenderer.invoke('token:stop-capture'),
    onCaptured: (callback: (value: unknown) => void) => on('token:captured', callback)
  },
  catalog: {
    get: () => ipcRenderer.invoke('catalog:get'),
    refresh: (force = true) => ipcRenderer.invoke('catalog:refresh', force),
    onUpdated: (callback: (value: unknown) => void) => on('catalog:updated', callback),
    onUpdateFailed: (callback: (value: string) => void) => on('catalog:update-failed', callback)
  },
  gacha: {
    startUpdate: (mode: GachaMode) => ipcRenderer.invoke('gacha:start', mode),
    listUIDs: () => ipcRenderer.invoke('gacha:list-uids'),
    getSummary: (uid: string) => ipcRenderer.invoke('gacha:summary', uid),
    onProgress: (callback: (value: unknown) => void) => on('gacha:progress', callback)
  },
  manual: {
    create: (payload: ManualRecordPayload) => ipcRenderer.invoke('manual:create', payload),
    update: (target: ManualRecordTarget, payload: ManualRecordPayload) =>
      ipcRenderer.invoke('manual:update', target, payload),
    delete: (target: ManualRecordTarget) => ipcRenderer.invoke('manual:delete', target)
  },
  standardPool: {
    get: () => ipcRenderer.invoke('standard-pool:get'),
    save: (config: StandardPoolConfig) => ipcRenderer.invoke('standard-pool:save', config)
  },
  backup: {
    import: () => ipcRenderer.invoke('backup:import'),
    export: () => ipcRenderer.invoke('backup:export')
  }
})
