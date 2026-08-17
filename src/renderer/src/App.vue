<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Download, Edit, Plus, Refresh, Upload } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type {
  CatalogView,
  FiveHistoryItem,
  GachaSummaryView,
  ManualRecordPayload,
  ManualRecordTarget,
  ModuleStats,
  ProgressEvent,
  StandardPoolConfig
} from '../../shared/types'
import GachaBarView from './components/GachaBarView.vue'
import GachaProgressDialog from './components/GachaProgressDialog.vue'
import ManualRecordDialog from './components/ManualRecordDialog.vue'
import StandardPoolDialog from './components/StandardPoolDialog.vue'
import { appendGachaProgressEvent } from './components/gachaProgress'

type DecoratedHistory = FiveHistoryItem & { isNonLimited?: boolean }
type DecoratedModule = ModuleStats & {
  probs: { five: number; four: number; three: number }
  avgPullsPerFive: number
  limitedStats: { limited: number; nonLimited: number; limitedPct: number; nonLimitedPct: number }
  fiveHistory: DecoratedHistory[]
}

const TYPE_NAMES: Record<string, string> = {
  '1': '常驻池',
  '3': '角色池',
  '4': '武器池',
  '6': '自选角色池',
  '7': '自选武器池'
}
const DISPLAY_ORDER = ['3', '4', '6', '7', '1']
const mode = ref<'incremental' | 'full'>('incremental')
const editMode = ref(false)
const loading = ref(false)
const lastError = ref('')
const uids = ref<Array<{ uid: string; lastUpdated: number }>>([])
const selectedUid = ref('')
const summary = ref<GachaSummaryView | null>(null)
const catalog = ref<CatalogView>({
  characters: [],
  weapons: [],
  updatedAt: 0,
  imageFailureCount: 0
})
const catalogLoading = ref(false)
const standardPool = ref<StandardPoolConfig>({ characters: [], weapons: [] })
const standardVisible = ref(false)
const standardSaving = ref(false)
const captureVisible = ref(false)
const pendingStartAfterToken = ref(false)
const taskId = ref('')
const progressVisible = ref(false)
const progressEvents = ref<ProgressEvent[]>([])
const progressPercent = ref(0)
const progressIndeterminate = ref(true)
const manualVisible = ref(false)
const manualMode = ref<'create' | 'edit'>('create')
const manualLoading = ref(false)
const manualInitial = ref<Partial<ManualRecordPayload> | null>(null)
const manualTarget = ref<ManualRecordTarget | null>(null)
let disposers: Array<() => void> = []

const decoratedModules = computed<Record<string, DecoratedModule>>(() => {
  const result: Record<string, DecoratedModule> = {}
  const characterSet = new Set(standardPool.value.characters)
  const weaponSet = new Set(standardPool.value.weapons)
  Object.entries(summary.value?.modules ?? {}).forEach(([typeId, module]) => {
    let limited = 0,
      nonLimited = 0
    const history = module.fiveHistory.map((entry) => {
      const ordinary = isWeaponEntry(entry.itemType)
        ? weaponSet.has(entry.name)
        : characterSet.has(entry.name)
      ordinary ? nonLimited++ : limited++
      return { ...entry, isNonLimited: ordinary }
    })
    const percent = (value: number): number =>
      module.total ? Number(((value / module.total) * 100).toFixed(2)) : 0
    const fiveTotal = limited + nonLimited
    const gaps = history.map((entry) => entry.gap).filter((value) => value > 0)
    result[typeId] = {
      ...module,
      fiveHistory: history,
      probs: {
        five: percent(module.fiveCount),
        four: percent(module.fourCount),
        three: percent(module.threeCount)
      },
      avgPullsPerFive: gaps.length
        ? Number((gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2))
        : 0,
      limitedStats: {
        limited,
        nonLimited,
        limitedPct: fiveTotal ? Number(((limited / fiveTotal) * 100).toFixed(2)) : 0,
        nonLimitedPct: fiveTotal ? Number(((nonLimited / fiveTotal) * 100).toFixed(2)) : 0
      }
    }
  })
  return result
})
const typesToShow = computed(() =>
  DISPLAY_ORDER.filter((type) => Number(decoratedModules.value[type]?.total || 0) > 0)
)
const missingCatalogText = computed(() =>
  (summary.value?.missingCatalogItems ?? [])
    .map((item) => `${item.name}（${item.itemType === 'weapon' ? '武器' : '角色'}）`)
    .join('、')
)
const catalogUpdatedText = computed(() =>
  catalog.value.updatedAt ? new Date(catalog.value.updatedAt).toLocaleString() : '尚未更新'
)
const manualPoolOptions = computed(() =>
  [...new Set([...DISPLAY_ORDER, ...Object.keys(summary.value?.modules ?? {})])].map((value) => ({
    value,
    label: TYPE_NAMES[value] ?? value,
    itemType: ['4', '7'].includes(value) ? '武器' : ['3', '6'].includes(value) ? '角色' : undefined
  }))
)
const isWeaponEntry = (itemType: string): boolean => /武器|weapon/i.test(itemType)
const formatDate = (timestamp?: number): string => {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const loadSummary = async (): Promise<void> => {
  summary.value = selectedUid.value ? await window.gf2.gacha.getSummary(selectedUid.value) : null
}
const loadUIDs = async (): Promise<void> => {
  uids.value = await window.gf2.gacha.listUIDs()
  if (!uids.value.some((row) => row.uid === selectedUid.value))
    selectedUid.value = uids.value[0]?.uid ?? ''
  await loadSummary()
}
const selectUid = async (): Promise<void> => {
  await loadSummary()
}

const confirmCertificateGuide = async (): Promise<boolean> => {
  const status = await window.gf2.token.certificateStatus()
  if (status.installed) return true

  try {
    await ElMessageBox.confirm(
      `<div class="certificate-guide">
        <p>接下来会打开 Windows 证书导入向导，请按以下内容填写：</p>
        <ol>
          <li><b>存储位置：</b>当前计算机</li>
          <li>选择“<b>将所有的证书都放入下列存储</b>”</li>
          <li><b>证书存储：</b>受信任的根证书颁发机构</li>
        </ol>
      </div>`,
      '导入 GF2 代理证书',
      {
        confirmButtonText: '我已了解，继续',
        cancelButtonText: '取消',
        dangerouslyUseHTMLString: true,
        customClass: 'certificate-guide-message',
        closeOnClickModal: false
      }
    )
    await window.gf2.token.openCertificateWizard()
    pendingStartAfterToken.value = false
    ElMessage.info('请完成证书安装，然后重新点击“抓取抽卡记录”')
    return false
  } catch {
    return false
  }
}

const beginCapture = async (autoStart = false): Promise<void> => {
  pendingStartAfterToken.value = autoStart
  try {
    if (!(await confirmCertificateGuide())) {
      pendingStartAfterToken.value = false
      return
    }
    await window.gf2.token.startCapture()
    captureVisible.value = true
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '开始获取 Token 失败')
  }
}
const stopCapture = async (): Promise<void> => {
  await window.gf2.token.stopCapture()
  captureVisible.value = false
  pendingStartAfterToken.value = false
}

const startUpdate = async (): Promise<void> => {
  lastError.value = ''
  loading.value = true
  progressVisible.value = true
  progressEvents.value = []
  progressPercent.value = 8
  progressIndeterminate.value = true
  try {
    taskId.value = (await window.gf2.gacha.startUpdate(mode.value)).taskId
  } catch (error) {
    loading.value = false
    progressVisible.value = false
    ElMessage.error(error instanceof Error ? error.message : '启动更新失败')
  }
}

const handleProgress = async (event: ProgressEvent): Promise<void> => {
  if (taskId.value && event.taskId !== taskId.value) return
  progressEvents.value = appendGachaProgressEvent(progressEvents.value, event) as ProgressEvent[]
  if (event.event === 'pageFetched') progressPercent.value = Math.min(95, progressPercent.value + 4)
  if (event.event === 'completed') {
    loading.value = false
    progressPercent.value = 100
    progressIndeterminate.value = false
    await loadUIDs()
    window.setTimeout(() => {
      progressVisible.value = false
    }, 350)
    ElMessage.success(`抽卡记录已更新，新增 ${Number(event.added ?? 0)} 条`)
  }
  if (event.event === 'failed') {
    loading.value = false
    progressVisible.value = false
    const message = String(event.message ?? '抽卡更新失败')
    lastError.value = message
    if (
      /access token|authorization|web token|token\s*(?:err(?:or)?|invalid|expired)|401|403/i.test(
        message
      )
    ) {
      ElMessage.warning('缺少有效的 GF2 Token，正在自动获取')
      await beginCapture(true)
    } else ElMessage.error(message)
  }
}

const refreshCatalog = async (): Promise<void> => {
  catalogLoading.value = true
  try {
    catalog.value = await window.gf2.catalog.refresh()
    await loadSummary()
    const detail = `图鉴已更新：${catalog.value.characters.length} 位角色、${catalog.value.weapons.length} 把武器`
    if (catalog.value.imageFailureCount)
      ElMessage.warning(`${detail}；${catalog.value.imageFailureCount} 张图片下载失败，请稍后重试`)
    else ElMessage.success(detail)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '图鉴更新失败')
  } finally {
    catalogLoading.value = false
  }
}
const savePool = async (config: StandardPoolConfig): Promise<void> => {
  standardSaving.value = true
  try {
    standardPool.value = await window.gf2.standardPool.save(config)
    standardVisible.value = false
    ElMessage.success('常驻池配置已保存')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存常驻池失败')
  } finally {
    standardSaving.value = false
  }
}
const exportBackup = async (): Promise<void> => {
  try {
    const path = await window.gf2.backup.export()
    if (path) ElMessage.success(`备份已导出：${path}`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '导出失败')
  }
}
const importBackup = async (): Promise<void> => {
  try {
    const result = await window.gf2.backup.import()
    if (!result) return
    standardPool.value = await window.gf2.standardPool.get()
    await loadUIDs()
    ElMessage.success(`导入完成：新增 ${result.inserted} 条，跳过 ${result.skipped} 条`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '导入失败')
  }
}

const openCreate = (): void => {
  if (!editMode.value) {
    ElMessage.warning('请先开启编辑模式')
    return
  }
  manualMode.value = 'create'
  manualTarget.value = null
  const pool = manualPoolOptions.value[0]
  manualInitial.value = {
    uid: selectedUid.value,
    gachaType: pool?.value,
    itemType: pool?.label.includes('武器') ? '武器' : '角色'
  }
  manualVisible.value = true
}
const openEdit = (entry: DecoratedHistory, typeId: string): void => {
  if (!editMode.value || !entry.recordId) return
  manualMode.value = 'edit'
  manualTarget.value = {
    uid: selectedUid.value,
    gachaType: entry.gachaType || typeId,
    recordId: entry.recordId,
    manualObjectId: entry.manualObjectId,
    gap: entry.gap || 1
  }
  manualInitial.value = {
    uid: selectedUid.value,
    gachaType: entry.gachaType || typeId,
    poolName: entry.poolName || TYPE_NAMES[typeId],
    name: entry.name,
    itemType: entry.itemType,
    pulls: entry.gap,
    date: formatDate(entry.timeNum)
  }
  manualVisible.value = true
}
const submitManual = async (payload: ManualRecordPayload): Promise<void> => {
  manualLoading.value = true
  try {
    if (manualMode.value === 'edit' && manualTarget.value)
      await window.gf2.manual.update(manualTarget.value, payload)
    else await window.gf2.manual.create(payload)
    manualVisible.value = false
    selectedUid.value = payload.uid
    await loadUIDs()
    ElMessage.success(manualMode.value === 'edit' ? '补录段已更新' : '补录数据已生成')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存补录失败')
  } finally {
    manualLoading.value = false
  }
}
const deleteManual = async (entry: DecoratedHistory, typeId: string): Promise<void> => {
  if (!editMode.value || !entry.recordId) return
  try {
    await ElMessageBox.confirm('将删除该进度条对应的一整段抽卡记录。', '删除记录段', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
    await window.gf2.manual.delete({
      uid: selectedUid.value,
      gachaType: entry.gachaType || typeId,
      recordId: entry.recordId,
      manualObjectId: entry.manualObjectId,
      gap: entry.gap || 1
    })
    await loadUIDs()
    ElMessage.success('记录段已删除')
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(error instanceof Error ? error.message : '删除失败')
  }
}

onMounted(async () => {
  disposers = [
    window.gf2.gacha.onProgress((event) => {
      void handleProgress(event)
    }),
    window.gf2.token.onCaptured(() => {
      captureVisible.value = false
      ElMessage.success('已获取并保存 GF2 Token')
      if (pendingStartAfterToken.value) {
        pendingStartAfterToken.value = false
        void startUpdate()
      }
    })
  ]
  try {
    ;[catalog.value, standardPool.value] = await Promise.all([
      window.gf2.catalog.get(),
      window.gf2.standardPool.get()
    ])
    await loadUIDs()
  } catch (error) {
    lastError.value = error instanceof Error ? error.message : '初始化失败'
  }
})
onBeforeUnmount(() => {
  disposers.forEach((dispose) => dispose())
  void window.gf2.token.stopCapture()
})
</script>

<template>
  <div class="app-shell">
    <main>
      <section class="gacha-panel">
        <article class="control-panel">
          <el-select
            v-model="selectedUid"
            placeholder="选择 UID"
            class="uid-select"
            @change="selectUid"
            ><el-option v-for="item in uids" :key="item.uid" :label="item.uid" :value="item.uid"
          /></el-select>
          <el-select v-model="mode" class="mode-select"
            ><el-option label="增量更新（推荐）" value="incremental" /><el-option
              label="全量更新（校准）"
              value="full"
          /></el-select>
          <el-button type="success" :loading="loading" @click="startUpdate">抓取抽卡记录</el-button>
          <el-button plain @click="standardVisible = true">常驻配置</el-button>
          <el-button plain :icon="Refresh" :loading="catalogLoading" @click="refreshCatalog"
            >更新图鉴</el-button
          >
          <span class="catalog-updated-at">上次更新：{{ catalogUpdatedText }}</span>
          <div class="backup-actions">
            <el-button plain :icon="Upload" @click="importBackup">导入</el-button>
            <el-button plain :icon="Download" @click="exportBackup">导出</el-button>
          </div>
        </article>
        <el-alert
          v-if="lastError"
          type="error"
          :closable="true"
          show-icon
          class="error-alert"
          @close="lastError = ''"
          >{{ lastError }}</el-alert
        >
        <div v-if="missingCatalogText" class="catalog-warning" role="alert">
          <div>
            <b>当前图鉴无法匹配以下抽取对象，请点击顶部“更新图鉴”</b>
            <span>{{ missingCatalogText }}</span>
          </div>
        </div>
        <section v-if="summary" class="summary-shell">
          <GachaBarView
            :modules="decoratedModules"
            :type-name-map="TYPE_NAMES"
            :types-to-show="typesToShow"
            :editable="editMode"
            @edit="openEdit"
            @delete="deleteManual"
          >
            <template #tab-actions>
              <el-tooltip :content="editMode ? '关闭编辑' : '开启编辑'">
                <el-button
                  :type="editMode ? 'warning' : 'info'"
                  :icon="Edit"
                  circle
                  plain
                  @click="editMode = !editMode"
                />
              </el-tooltip>
              <el-tooltip content="手动补录">
                <el-button
                  type="primary"
                  :icon="Plus"
                  circle
                  plain
                  :disabled="!editMode"
                  @click="openCreate"
                />
              </el-tooltip>
            </template>
          </GachaBarView>
        </section>
        <div v-else class="empty-state">
          <div class="empty-emblem">05</div>
          <h3>还没有可展示的抽卡统计</h3>
          <p>点击抓取记录即可开始；需要授权时将自动引导获取，本地字典也会自动读取。</p>
          <el-button type="primary" @click="startUpdate">开始建立本地档案</el-button>
        </div>
      </section>
    </main>
    <GachaProgressDialog
      :visible="progressVisible"
      :task-id="taskId"
      :events="progressEvents"
      :percent="progressPercent"
      :indeterminate="progressIndeterminate"
      :type-name-map="TYPE_NAMES"
      @update:visible="progressVisible = $event"
    />
    <ManualRecordDialog
      v-model="manualVisible"
      :mode="manualMode"
      :uid="selectedUid"
      :pool-options="manualPoolOptions"
      :characters="catalog.characters"
      :weapons="catalog.weapons"
      :standard-pool="standardPool"
      :initial="manualInitial"
      :loading="manualLoading"
      @submit="submitManual"
    />
    <StandardPoolDialog
      v-model="standardVisible"
      :characters="catalog.characters"
      :weapons="catalog.weapons"
      :selected="standardPool"
      :saving="standardSaving"
      @save="savePool"
    />
    <el-dialog
      v-model="captureVisible"
      title="正在获取 GF2 Token"
      width="520px"
      :close-on-click-modal="false"
      :show-close="false"
      ><div class="capture">
        <span class="pulse" />
        <div>
          <b>代理已开启</b>
          <p>请打开 GF2 游戏内抽卡历史页面完成一次请求。捕获成功后代理会自动关闭并恢复系统设置。</p>
        </div>
      </div>
      <template #footer
        ><el-button @click="stopCapture">取消并恢复代理</el-button></template
      ></el-dialog
    >
  </div>
</template>

<style scoped>
.app-shell {
  height: 100%;
  background:
    radial-gradient(circle at 88% 5%, rgb(92 151 124/0.11), transparent 27%),
    linear-gradient(135deg, #f7f8f3 0, #f1f4ee 55%, #edf1eb 100%);
}
main {
  height: 100%;
  padding: 24px 28px 30px;
  overflow: auto;
}
.gacha-panel {
  max-width: 1500px;
  margin: 0 auto;
}
.control-panel {
  display: flex;
  gap: 9px;
  align-items: center;
  flex-wrap: wrap;
  padding: 14px;
  border: 1px solid #dce3dc;
  border-radius: 12px;
  background: rgb(255 255 255/0.88);
  box-shadow: 0 10px 30px rgb(39 57 47/0.07);
  backdrop-filter: blur(12px);
}
.backup-actions {
  display: flex;
  margin-left: auto;
}
.catalog-updated-at {
  color: #7a8b82;
  font-size: 11px;
  white-space: nowrap;
}
.uid-select {
  width: 190px;
}
.mode-select {
  width: 180px;
}
:global(.certificate-guide-message) {
  border-top: 4px solid #315f4c;
}
:global(.certificate-guide-message .certificate-guide) {
  color: #52635a;
  font-size: 13px;
  line-height: 1.75;
}
:global(.certificate-guide-message .certificate-guide p) {
  margin: 0 0 10px;
}
:global(.certificate-guide-message .certificate-guide ol) {
  margin: 0;
  padding-left: 22px;
}
:global(.certificate-guide-message .certificate-guide b) {
  color: #244b3b;
}
.error-alert {
  margin-top: 12px;
}
.catalog-warning {
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  padding: 11px 14px;
  border: 1px solid #e8c98f;
  border-radius: 8px;
  color: #805b1d;
  background: #fdf6e8;
}
.catalog-warning div {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.catalog-warning b {
  font-size: 13px;
}
.catalog-warning span {
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.summary-shell {
  margin-top: 14px;
}
.empty-state {
  display: grid;
  min-height: 430px;
  margin-top: 14px;
  place-items: center;
  align-content: center;
  gap: 10px;
  border: 1px dashed #cdd7cf;
  border-radius: 14px;
  color: #7e8e85;
  background: rgb(255 255 255/0.58);
}
.empty-state h3,
.empty-state p {
  margin: 0;
}
.empty-state h3 {
  color: #344f43;
}
.empty-state p {
  font-size: 12px;
}
.empty-emblem {
  color: #d6ddd7;
  font: 900 72px/0.9 'Bahnschrift';
  letter-spacing: -0.08em;
}
.capture {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  padding: 14px;
  border-left: 3px solid #3b8265;
  background: #eef7f2;
}
.capture p {
  margin: 5px 0 0;
  color: #687a70;
  font-size: 12px;
}
.pulse {
  width: 12px;
  height: 12px;
  margin-top: 4px;
  border-radius: 50%;
  background: #3b8a67;
  box-shadow: 0 0 0 0 rgb(59 138 103/0.35);
  animation: pulse 1.5s infinite;
}
@keyframes pulse {
  70% {
    box-shadow: 0 0 0 10px transparent;
  }
}
</style>
