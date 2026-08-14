<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Download, Edit, Plus, Upload } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type {
  CatalogView,
  FiveHistoryItem,
  GachaAuthView,
  GachaSummaryView,
  ManualRecordPayload,
  ManualRecordTarget,
  ModuleStats,
  ProgressEvent,
  StandardPoolConfig
} from '../../shared/types'
import WindowBar from './components/WindowBar.vue'
import GachaBarView from './components/GachaBarView.vue'
import GachaCharts from './components/GachaCharts.vue'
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
const viewMode = ref<'bars' | 'charts'>('bars')
const editMode = ref(false)
const loading = ref(false)
const lastError = ref('')
const auth = ref<GachaAuthView>({ token: '', uid: '', updatedAt: 0 })
const uids = ref<Array<{ uid: string; lastUpdated: number }>>([])
const selectedUid = ref('')
const summary = ref<GachaSummaryView | null>(null)
const catalog = ref<CatalogView>({ characters: [], weapons: [], updatedAt: 0 })
const catalogLoading = ref(false)
const standardPool = ref<StandardPoolConfig>({ characters: [], weapons: [] })
const standardVisible = ref(false)
const standardSaving = ref(false)
const captureVisible = ref(false)
const captureStarting = ref(false)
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

const tokenFresh = computed(() => {
  if (!auth.value.updatedAt) return false
  const updated = new Date(auth.value.updatedAt),
    now = new Date()
  return (
    updated.getFullYear() === now.getFullYear() &&
    updated.getMonth() === now.getMonth() &&
    updated.getDate() === now.getDate()
  )
})
const tokenStatus = computed(() =>
  !auth.value.token
    ? '尚未获取 GF2 Token'
    : tokenFresh.value
      ? 'Token 今日已更新'
      : 'Token 可能已过期'
)
const decoratedModules = computed<Record<string, DecoratedModule>>(() => {
  const result: Record<string, DecoratedModule> = {}
  const characterSet = new Set(standardPool.value.characters)
  const weaponSet = new Set(standardPool.value.weapons)
  Object.entries(summary.value?.modules ?? {}).forEach(([typeId, module]) => {
    let limited = 0,
      nonLimited = 0
    const history = module.fiveHistory.map((entry) => {
      const ordinary =
        typeof entry.isNonLimited === 'boolean'
          ? entry.isNonLimited
          : isWeaponEntry(entry.itemType)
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
const manualPoolOptions = computed(() =>
  [...new Set([...DISPLAY_ORDER, ...Object.keys(summary.value?.modules ?? {})])].map((value) => ({
    value,
    label: TYPE_NAMES[value] ?? value
  }))
)
const isWeaponEntry = (itemType: string): boolean => /武器|weapon/i.test(itemType)
const formatDate = (timestamp?: number): string =>
  timestamp ? new Date(timestamp).toISOString().slice(0, 10) : ''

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

const beginCapture = async (autoStart = false): Promise<void> => {
  pendingStartAfterToken.value = autoStart
  captureStarting.value = true
  try {
    await window.gf2.token.startCapture()
    captureVisible.value = true
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '开始获取 Token 失败')
  } finally {
    captureStarting.value = false
  }
}
const stopCapture = async (): Promise<void> => {
  await window.gf2.token.stopCapture()
  captureVisible.value = false
  pendingStartAfterToken.value = false
}

const startUpdate = async (): Promise<void> => {
  if (!auth.value.token) {
    await beginCapture(true)
    return
  }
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
    if (/access token|authorization|web token|401|403/i.test(message)) {
      ElMessage.warning('GF2 Token 已失效，请重新获取')
      await beginCapture(true)
    } else ElMessage.error(message)
  }
}

const refreshCatalog = async (): Promise<void> => {
  catalogLoading.value = true
  try {
    catalog.value = await window.gf2.catalog.refresh(true)
    await loadSummary()
    ElMessage.success(
      `图鉴已更新：${catalog.value.characters.length} 位角色、${catalog.value.weapons.length} 把武器`
    )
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
    date: formatDate(entry.timeNum),
    isNonLimited: Boolean(entry.isNonLimited)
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
    window.gf2.token.onCaptured((value) => {
      auth.value = value
      captureVisible.value = false
      ElMessage.success('已获取并保存 GF2 Token')
      if (pendingStartAfterToken.value) {
        pendingStartAfterToken.value = false
        void startUpdate()
      }
    }),
    window.gf2.catalog.onUpdated((value) => {
      catalog.value = value
      void loadSummary()
      ElMessage.success('今日 GF2 图鉴已自动更新')
    }),
    window.gf2.catalog.onUpdateFailed((message) => {
      ElMessage.warning(message)
    })
  ]
  try {
    ;[auth.value, catalog.value, standardPool.value] = await Promise.all([
      window.gf2.auth.get(),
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
    <WindowBar />
    <main>
      <section class="page-heading">
        <div>
          <span>RECRUITMENT ARCHIVE</span>
          <h1>少女前线 2 · 抽卡记录</h1>
          <p>本地字典解析、记录归档与卡池统计均在本机完成。</p>
        </div>
        <div class="catalog-chip">
          <small>HANDBOOK CACHE</small
          ><b>{{ catalog.characters.length }} / {{ catalog.weapons.length }}</b
          ><span>角色 / 武器</span>
        </div>
      </section>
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
          <el-button @click="loadUIDs">刷新 UID</el-button>
          <el-button plain @click="standardVisible = true">常驻配置</el-button>
          <el-button type="primary" plain :loading="captureStarting" @click="beginCapture(false)"
            >获取 Token</el-button
          >
          <el-button plain :icon="Upload" @click="importBackup">导入</el-button>
          <el-button plain :icon="Download" @click="exportBackup">导出</el-button>
          <span class="token-status" :class="{ fresh: tokenFresh, warn: !auth.token }">{{
            tokenStatus
          }}</span>
          <el-radio-group v-model="viewMode" class="view-switch" size="small"
            ><el-radio-button label="bars">进度条视图</el-radio-button
            ><el-radio-button label="charts">图表视图</el-radio-button></el-radio-group
          >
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
        <section v-if="summary" class="summary-shell">
          <div class="summary-actions">
            <el-tooltip :content="editMode ? '关闭编辑' : '开启编辑'"
              ><el-button
                :type="editMode ? 'warning' : 'info'"
                :icon="Edit"
                circle
                plain
                @click="editMode = !editMode" /></el-tooltip
            ><el-tooltip content="手动补录"
              ><el-button
                type="primary"
                :icon="Plus"
                circle
                plain
                :disabled="!editMode"
                @click="openCreate"
            /></el-tooltip>
          </div>
          <GachaBarView
            v-if="viewMode === 'bars'"
            :modules="decoratedModules"
            :type-name-map="TYPE_NAMES"
            :types-to-show="typesToShow"
            :editable="editMode"
            @edit="openEdit"
            @delete="deleteManual"
          />
          <GachaCharts
            v-else
            :modules="decoratedModules"
            :type-name-map="TYPE_NAMES"
            :types-to-show="typesToShow"
          />
        </section>
        <div v-else class="empty-state">
          <div class="empty-emblem">05</div>
          <h3>还没有可展示的抽卡统计</h3>
          <p>先获取 Token 并抓取记录；本地字典将自动从游戏目录读取。</p>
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
      :initial="manualInitial"
      :loading="manualLoading"
      @submit="submitManual"
    />
    <StandardPoolDialog
      v-model="standardVisible"
      :characters="catalog.characters"
      :weapons="catalog.weapons"
      :selected="standardPool"
      :loading="catalogLoading"
      :saving="standardSaving"
      :updated-at="catalog.updatedAt"
      @refresh="refreshCatalog"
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
  height: calc(100% - 64px);
  padding: 24px 28px 30px;
  overflow: auto;
}
.page-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  max-width: 1500px;
  margin: 0 auto 18px;
  padding: 0 4px;
}
.page-heading > div:first-child > span {
  color: #c8654f;
  font:
    800 10px/1 'Bahnschrift',
    'Microsoft YaHei';
  letter-spacing: 0.2em;
}
.page-heading h1 {
  margin: 7px 0 4px;
  color: #203b31;
  font:
    800 30px/1.12 'Bahnschrift SemiCondensed',
    'Microsoft YaHei';
  letter-spacing: -0.025em;
}
.page-heading p {
  margin: 0;
  color: #819087;
  font-size: 12px;
}
.catalog-chip {
  display: grid;
  grid-template-columns: auto auto;
  gap: 2px 12px;
  align-items: end;
  padding: 11px 15px;
  border: 1px solid #d8dfd8;
  border-radius: 4px 12px 4px 4px;
  background: rgb(255 255 255/0.72);
  box-shadow: 0 8px 24px rgb(45 66 54/0.06);
}
.catalog-chip small {
  grid-column: 1/-1;
  color: #8c9891;
  font: 700 8px/1 'Bahnschrift';
  letter-spacing: 0.16em;
}
.catalog-chip b {
  color: #284c3e;
  font: 800 20px/1 'Bahnschrift';
}
.catalog-chip span {
  color: #87948d;
  font-size: 10px;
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
.uid-select {
  width: 190px;
}
.mode-select {
  width: 180px;
}
.token-status {
  padding: 4px 9px;
  border-radius: 20px;
  color: #b87832;
  background: #fff3df;
  font-size: 11px;
  font-weight: 700;
}
.token-status.fresh {
  color: #2f7d5f;
  background: #e7f4ed;
}
.token-status.warn {
  color: #bd4d46;
  background: #fbe9e7;
}
.view-switch {
  margin-left: auto;
}
.error-alert {
  margin-top: 12px;
}
.summary-shell {
  position: relative;
  margin-top: 14px;
}
.summary-actions {
  position: absolute;
  z-index: 4;
  top: 15px;
  right: 16px;
  display: flex;
  gap: 8px;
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
@media (max-width: 1180px) {
  .view-switch {
    margin-left: 0;
  }
  .page-heading {
    align-items: flex-start;
  }
  .catalog-chip {
    display: none;
  }
}
</style>
