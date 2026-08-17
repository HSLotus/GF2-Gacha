import type {
  CatalogView,
  GachaAuthView,
  GachaMode,
  GachaSummaryView,
  GachaUIDItem,
  ImportResult,
  ManualRecordPayload,
  ManualRecordTarget,
  ProgressEvent,
  StandardPoolConfig,
  UpdateResult
} from '../shared/types'

interface Gf2Api {
  window: { minimize(): Promise<void>; toggleMaximize(): Promise<boolean>; close(): Promise<void> }
  auth: { get(): Promise<GachaAuthView> }
  token: {
    certificateStatus(): Promise<{
      installed: boolean
      store?: 'CurrentUser' | 'LocalMachine'
      thumbprint: string
    }>
    openCertificateWizard(): Promise<{ ok: boolean; thumbprint?: string }>
    startCapture(): Promise<{ success: boolean; error?: string }>
    stopCapture(): Promise<void>
    onCaptured(callback: (value: GachaAuthView) => void): () => void
  }
  catalog: {
    get(): Promise<CatalogView>
    refresh(force?: boolean): Promise<CatalogView>
    onUpdated(callback: (value: CatalogView) => void): () => void
    onUpdateFailed(callback: (message: string) => void): () => void
  }
  gacha: {
    startUpdate(mode: GachaMode): Promise<UpdateResult>
    listUIDs(): Promise<GachaUIDItem[]>
    getSummary(uid: string): Promise<GachaSummaryView>
    onProgress(callback: (value: ProgressEvent) => void): () => void
  }
  manual: {
    create(payload: ManualRecordPayload): Promise<unknown>
    update(target: ManualRecordTarget, payload: ManualRecordPayload): Promise<unknown>
    delete(target: ManualRecordTarget): Promise<unknown>
  }
  standardPool: {
    get(): Promise<StandardPoolConfig>
    save(config: StandardPoolConfig): Promise<StandardPoolConfig>
  }
  backup: {
    import(): Promise<(ImportResult & { filePath?: string }) | null>
    export(): Promise<string | null>
  }
}

declare global {
  interface Window {
    gf2: Gf2Api
  }
}
export {}
