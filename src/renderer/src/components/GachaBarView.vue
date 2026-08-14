<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Delete, Edit } from '@element-plus/icons-vue'

type DecoratedHistoryItem = {
  name: string
  itemType: string
  gap: number
  time: string
  timeNum?: number
  recordId?: string
  gachaType?: string
  poolName?: string
  manualObjectId?: string
  isNonLimited?: boolean
  isOffBanner?: boolean
  isFree?: boolean
  avatar?: string
}

type DecoratedModule = {
  total: number
  fiveHistory: DecoratedHistoryItem[]
  sinceLastFive: number
}

const props = defineProps<{
  modules: Record<string, DecoratedModule>
  typeNameMap: Record<string, string>
  typesToShow: string[]
  editable?: boolean
}>()

const emit = defineEmits<{
  edit: [entry: DecoratedHistoryItem, typeId: string]
  delete: [entry: DecoratedHistoryItem, typeId: string]
}>()

const activeType = ref('')

const types = computed(() => {
  const candidates = props.typesToShow.length > 0 ? props.typesToShow : Object.keys(props.modules)
  return candidates.filter((typeId) => Number(props.modules[typeId]?.total || 0) > 0)
})

const getTypeName = (typeId: string): string => props.typeNameMap[typeId] ?? typeId

const isWeaponEntry = (entry: DecoratedHistoryItem, typeId: string): boolean => {
  const itemType = String(entry.itemType ?? '')
    .trim()
    .toLowerCase()
  if (itemType) {
    return itemType.includes('武器') || itemType.includes('weapon')
  }
  return getTypeName(typeId).includes('武器')
}

const getHistory = (typeId: string): DecoratedHistoryItem[] => {
  const history = props.modules[typeId]?.fiveHistory ?? []
  return Array.isArray(history) ? [...history].reverse() : []
}

const clampGap = (gap: number): number => {
  if (gap < 10) {
    return 10
  }
  if (gap > 80) {
    return 80
  }
  return gap
}

const gapPercent = (gap: number): number => Math.round((clampGap(Number(gap || 0)) / 90) * 100)

const gapColor = (gap: number): string => {
  const value = Number(gap || 0)
  if (value <= 30) {
    return '#2d8a62'
  }
  if (value <= 60) {
    return '#c1883b'
  }
  return '#cb564f'
}

const getStats = (
  typeId: string
): {
  totalDraws: number
  totalFive: number
  nonLimitedFive: number
  avgLimited: number | null
} => {
  const history = props.modules[typeId]?.fiveHistory ?? []
  const totalDraws =
    history.reduce((sum, entry) => sum + Number(entry?.gap || 0), 0) +
    Number(props.modules[typeId]?.sinceLastFive || 0)
  const totalFive = history.length
  const nonLimitedFive = history.filter((entry) =>
    Boolean(entry?.isNonLimited || entry?.isOffBanner)
  ).length
  const limitedCount = Math.max(totalFive - nonLimitedFive, 0)
  const avgLimited = limitedCount > 0 ? Number((totalDraws / limitedCount).toFixed(1)) : null

  return {
    totalDraws,
    totalFive,
    nonLimitedFive,
    avgLimited
  }
}

onMounted(() => {
  if (types.value.length > 0) {
    activeType.value = types.value[0]
  }
})

watch(types, (nextTypes) => {
  if (nextTypes.length === 0) {
    activeType.value = ''
    return
  }

  if (!nextTypes.includes(activeType.value)) {
    activeType.value = nextTypes[0]
  }
})
</script>

<template>
  <div class="bar-view">
    <div v-if="types.length > 0" class="stat-grid">
      <el-card v-for="typeId in types" :key="`stats-${typeId}`" class="stat-card" shadow="hover">
        <div class="stat-title">{{ getTypeName(typeId) }}</div>
        <div class="stat-total">{{ getStats(typeId).totalDraws }} 抽</div>
        <div class="stat-meta">
          <div class="meta-block">
            <div class="meta-value-row">
              <span class="meta-number">{{ getStats(typeId).totalFive }}</span>
              <span
                class="meta-number meta-trailing"
                :class="{ warn: getStats(typeId).nonLimitedFive > 0 }"
              >
                /{{ getStats(typeId).nonLimitedFive }}
              </span>
            </div>
            <span class="meta-label">总五星 / 歪</span>
          </div>
          <div class="meta-block">
            <span class="meta-number">{{ getStats(typeId).avgLimited ?? '-' }}</span>
            <span class="meta-label">平均 UP 抽数</span>
          </div>
        </div>
      </el-card>
    </div>

    <slot name="between" />

    <div v-if="types.length > 0" class="tabs-shell">
      <el-tabs v-model="activeType" class="type-tabs">
        <el-tab-pane
          v-for="typeId in types"
          :key="typeId"
          :name="typeId"
          :label="getTypeName(typeId)"
        >
          <div class="history-list">
            <div
              v-for="entry in getHistory(typeId)"
              :key="`${typeId}-${entry.recordId || entry.name}-${entry.gap}`"
              class="history-row"
            >
              <div class="name-cell">
                <span
                  class="avatar-shell"
                  :class="isWeaponEntry(entry, typeId) ? 'weapon-art' : 'character-art'"
                >
                  <span class="avatar-art-frame">
                    <img
                      v-if="entry.avatar"
                      :src="entry.avatar"
                      :alt="entry.name"
                      class="history-avatar"
                      loading="lazy"
                    />
                    <span v-else class="avatar-fallback">{{ entry.name.slice(0, 1) }}</span>
                  </span>
                  <span
                    v-if="
                      entry.isNonLimited ||
                      entry.isOffBanner ||
                      entry.isOffBanner === false ||
                      entry.isFree
                    "
                    class="avatar-badge-stack"
                    aria-label="抽卡状态"
                  >
                    <span
                      v-if="entry.isNonLimited || entry.isOffBanner"
                      class="avatar-corner-badge is-off-banner"
                      >歪</span
                    >
                    <span v-else-if="entry.isOffBanner === false" class="avatar-corner-badge is-up"
                      >UP</span
                    >
                    <span v-if="entry.isFree" class="avatar-corner-badge is-free">免</span>
                  </span>
                </span>
              </div>
              <div class="progress-track">
                <div
                  class="progress-fill"
                  :style="{
                    width: `${gapPercent(entry.gap)}%`,
                    backgroundColor: entry.isFree ? '#9aa5b1' : gapColor(entry.gap)
                  }"
                />
                <span class="progress-label">{{ entry.gap }} 抽</span>
              </div>
              <div v-if="editable" class="row-actions">
                <el-tooltip content="编辑此段记录" placement="top">
                  <el-button
                    :icon="Edit"
                    circle
                    size="small"
                    :disabled="!entry.recordId"
                    @click="emit('edit', entry, typeId)"
                  />
                </el-tooltip>
                <el-tooltip content="删除此段记录" placement="top">
                  <el-button
                    :icon="Delete"
                    circle
                    size="small"
                    type="danger"
                    plain
                    :disabled="!entry.recordId"
                    @click="emit('delete', entry, typeId)"
                  />
                </el-tooltip>
              </div>
            </div>
            <div v-if="getHistory(typeId).length === 0" class="history-empty">
              该卡池已有 {{ props.modules[typeId]?.total ?? 0 }} 条记录，暂无五星记录。
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
      <div class="tabs-actions">
        <slot name="tab-actions" />
      </div>
    </div>

    <div v-else class="empty-copy">当前 UID 暂无五星历史记录。</div>
  </div>
</template>

<style scoped>
.bar-view {
  --progress-height: 42px;
  --progress-radius: 6px;

  width: 100%;
  display: grid;
  gap: 18px;
}

.history-empty {
  padding: 24px 16px;
  color: #8493a3;
  text-align: center;
}

.stat-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.stat-card {
  flex: 0 0 300px;
  max-width: 100%;
  border-radius: 18px;
  border: 1px solid #dbe4ec;
  background: linear-gradient(180deg, #fbfcfe 0%, #f4f7fb 100%);
  overflow: hidden;
}

.stat-card :deep(.el-card__body) {
  display: grid;
  padding: 20px 18px;
  background: inherit;
}

.stat-title {
  text-align: center;
  color: #697b8f;
  font-size: 13px;
}

.stat-total {
  margin-top: 8px;
  text-align: center;
  color: #1f3348;
  font-size: 30px;
  font-weight: 800;
}

.stat-meta {
  margin-top: 18px;
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.meta-block {
  display: grid;
  justify-items: center;
  gap: 4px;
  min-width: 0;
}

.meta-value-row {
  display: inline-flex;
  align-items: baseline;
  justify-content: center;
  gap: 0;
  flex-wrap: nowrap;
  white-space: nowrap;
}

.meta-number {
  color: #23374c;
  font-size: 20px;
  font-weight: 700;
}

.meta-trailing {
  color: #5f7184;
}

.meta-number.warn {
  color: #c45656;
}

.meta-label {
  color: #8394a6;
  font-size: 12px;
}

.tabs-shell {
  position: relative;
  border-radius: 18px;
  border: 1px solid #dae3eb;
  background: rgb(255 255 255 / 0.92);
  padding: 10px;
}

.tabs-shell :deep(.el-tabs__header) {
  padding-right: 104px;
}

.tabs-actions {
  position: absolute;
  top: 10px;
  right: 10px;
  display: inline-flex;
  height: 40px;
  gap: 8px;
  align-items: center;
}

.history-list {
  display: grid;
  gap: 10px;
  padding: 6px 4px 2px;
}

.history-row {
  display: grid;
  grid-template-columns: max-content minmax(220px, 1fr) auto;
  gap: 14px;
  align-items: center;
}

.name-cell {
  display: flex;
  align-items: center;
  min-width: 0;
}

.avatar-shell {
  position: relative;
  display: grid;
  place-items: center;
}

.avatar-art-frame {
  display: grid;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border: 1px solid #d8e0e7;
  border-radius: 8px;
  background: linear-gradient(145deg, #e6ebed, #f8faf9);
  place-items: center;
}

.avatar-shell.character-art {
  width: 60px;
  flex: 0 0 60px;
  aspect-ratio: 1;
}

.avatar-shell.weapon-art {
  width: 180px;
  flex: 0 0 180px;
  aspect-ratio: 279 / 99;
}

.history-avatar {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.character-art .history-avatar {
  object-fit: cover;
  object-position: top;
}

.avatar-fallback {
  color: #7b8c9a;
  font-size: 18px;
  font-weight: 800;
}

.avatar-badge-stack {
  position: absolute;
  z-index: 2;
  top: 0;
  right: 0;
  display: grid;
  justify-items: end;
  gap: 1px;
  pointer-events: none;
}

.avatar-corner-badge {
  display: inline-grid;
  min-width: 19px;
  height: 19px;
  padding: 0 4px;
  border: 0;
  border-bottom: 1px solid rgb(255 255 255 / 0.85);
  border-left: 1px solid rgb(255 255 255 / 0.85);
  border-radius: 0 7px 0 4px;
  box-shadow: 0 2px 5px rgb(32 48 64 / 0.2);
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  place-items: center;
}

.avatar-corner-badge + .avatar-corner-badge {
  border-radius: 4px 0 0 4px;
}

.avatar-corner-badge.is-off-banner {
  background: #e94f5d;
}

.avatar-corner-badge.is-up {
  background: #2d8a62;
}

.avatar-corner-badge.is-free {
  background: #7b8794;
}

.progress-track {
  position: relative;
  flex: 1;
  min-height: var(--progress-height);
  border-radius: var(--progress-radius);
  background: #eef3f7;
  overflow: hidden;
}

.progress-fill {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: var(--progress-radius);
}

.progress-label {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  height: var(--progress-height);
  padding-left: 12px;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}

.row-actions {
  display: flex;
  gap: 6px;
  align-items: center;
}

.empty-copy {
  padding: 36px 18px;
  border-radius: 18px;
  background: rgb(255 255 255 / 0.9);
  border: 1px solid #dde5ed;
  color: #7b8b9c;
  text-align: center;
}

@media (max-width: 780px) {
  .history-row {
    grid-template-columns: 1fr auto;
  }

  .progress-track {
    grid-column: 1 / -1;
  }
}
</style>
