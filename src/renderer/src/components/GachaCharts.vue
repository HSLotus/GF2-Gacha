<script setup lang="ts">
import * as echarts from 'echarts'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

type DecoratedHistoryItem = {
  name: string
  gap: number
  time?: string
  isNonLimited?: boolean
}

type DecoratedModule = {
  counts: {
    fiveWeapon: number
    fiveCharacter: number
    fourWeapon: number
    fourCharacter: number
    threeWeapon: number
  }
  total: number
  fiveCount: number
  fourCount: number
  threeCount: number
  sinceLastFive: number
  probs?: {
    five: number
    four: number
    three: number
  }
  avgPullsPerFive?: number
  limitedStats?: {
    limited: number
    nonLimited: number
    limitedPct: number
    nonLimitedPct: number
  }
  fiveHistory: DecoratedHistoryItem[]
  firstTime: number
  lastTime: number
}

const props = defineProps<{
  modules: Record<string, DecoratedModule>
  typeNameMap: Record<string, string>
  typesToShow: string[]
}>()

const chartRefs = ref<Record<string, HTMLDivElement | null>>({})
const chartInstances = new Map<string, echarts.ECharts>()

const activeTypes = computed(() => {
  const candidates = props.typesToShow.length > 0 ? props.typesToShow : Object.keys(props.modules)
  return candidates.filter((typeId) => Number(props.modules[typeId]?.total || 0) > 0)
})

const typeName = (typeId: string): string => props.typeNameMap[typeId] ?? typeId

const setChartRef = (element: HTMLDivElement | null, typeId: string): void => {
  chartRefs.value[typeId] = element
}

const formatDate = (timestamp: number): string => {
  if (!timestamp) {
    return ''
  }

  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}/${month}/${day}`
}

const formatRange = (module: DecoratedModule | undefined): string => {
  if (!module) {
    return ''
  }

  const start = formatDate(module.firstTime)
  const end = formatDate(module.lastTime)
  return start && end ? `${start} - ${end}` : ''
}

const renderChart = (typeId: string): void => {
  const element = chartRefs.value[typeId]
  const module = props.modules[typeId]
  if (!element || !module) {
    return
  }

  let instance = chartInstances.get(typeId)
  if (!instance) {
    instance = echarts.init(element)
    chartInstances.set(typeId, instance)
  }

  instance.setOption({
    tooltip: {
      trigger: 'item',
      formatter: '{b}: {c} ({d}%)'
    },
    legend: {
      top: 0,
      left: 'center',
      itemWidth: 12,
      itemHeight: 8,
      textStyle: {
        color: '#607486',
        fontSize: 12
      }
    },
    color: ['#d75858', '#d09a43', '#74a85a', '#4680cc'],
    series: [
      {
        type: 'pie',
        radius: ['42%', '72%'],
        center: ['50%', '56%'],
        label: {
          formatter: '{b}: {c}',
          color: '#4e6175',
          fontSize: 12
        },
        labelLine: {
          length: 12,
          length2: 10
        },
        data: [
          { name: '5星武器', value: module.counts?.fiveWeapon || 0 },
          { name: '5星角色', value: module.counts?.fiveCharacter || 0 },
          { name: '4星武器', value: module.counts?.fourWeapon || 0 },
          { name: '4星角色', value: module.counts?.fourCharacter || 0 }
        ]
      }
    ]
  })
}

const renderAllCharts = async (): Promise<void> => {
  await nextTick()
  activeTypes.value.forEach((typeId) => renderChart(typeId))
}

watch(
  () => props.modules,
  async () => {
    await renderAllCharts()
  },
  { deep: true }
)

watch(
  () => props.typesToShow,
  async () => {
    await renderAllCharts()
  }
)

onMounted(async () => {
  await renderAllCharts()
})

onBeforeUnmount(() => {
  chartInstances.forEach((instance) => {
    instance.dispose()
  })
  chartInstances.clear()
})
</script>

<template>
  <div class="charts-view">
    <article v-for="typeId in activeTypes" :key="typeId" class="module-card">
      <div class="module-header">
        <div>
          <h3>{{ typeName(typeId) }}</h3>
          <p>{{ formatRange(modules[typeId]) }}</p>
        </div>
        <span class="module-badge">{{ modules[typeId].total }} 抽</span>
      </div>

      <div
        :ref="(element) => setChartRef(element as HTMLDivElement | null, typeId)"
        class="module-chart"
      />

      <div class="module-summary">
        <p>
          一共 {{ modules[typeId].total }} 抽，已经 {{ modules[typeId].sinceLastFive }} 抽未出 5
          星。
        </p>
        <p>
          5 星：{{ modules[typeId].fiveCount }}（{{ modules[typeId].probs?.five ?? 0 }}%）； 4
          星：{{ modules[typeId].fourCount }}（{{ modules[typeId].probs?.four ?? 0 }}%）； 3 星：{{
            modules[typeId].threeCount
          }}（{{ modules[typeId].probs?.three ?? 0 }}%）
        </p>
        <p>5 星平均出货次数：{{ modules[typeId].avgPullsPerFive ?? 0 }}</p>
        <p>
          限定 / 非限定（5 星）： 限定 {{ modules[typeId].limitedStats?.limited ?? 0 }}（{{
            modules[typeId].limitedStats?.limitedPct ?? 0
          }}%）； 非限定 {{ modules[typeId].limitedStats?.nonLimited ?? 0 }}（{{
            modules[typeId].limitedStats?.nonLimitedPct ?? 0
          }}%）
        </p>
      </div>

      <div class="history-block">
        <div class="history-title">5 星抽取历史</div>
        <div class="history-list">
          <span
            v-for="entry in modules[typeId].fiveHistory"
            :key="`${typeId}-${entry.name}-${entry.gap}-${entry.time}`"
            class="history-item"
            :class="entry.isNonLimited ? 'non-limited' : 'limited'"
          >
            {{ entry.name }}[{{ entry.gap }}]
          </span>
        </div>
      </div>
    </article>
  </div>
</template>

<style scoped>
.charts-view {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: 16px;
}

.module-card {
  display: grid;
  gap: 14px;
  padding: 18px;
  border-radius: 20px;
  border: 1px solid #dae3ec;
  background: rgb(255 255 255 / 0.92);
  box-shadow: 0 14px 30px rgb(57 75 95 / 0.06);
}

.module-header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.module-header h3,
.module-header p {
  margin: 0;
}

.module-header h3 {
  color: #20354a;
  font-size: 18px;
}

.module-header p {
  margin-top: 6px;
  color: #7d8f9f;
  font-size: 12px;
}

.module-badge {
  padding: 8px 12px;
  border-radius: 999px;
  background: rgb(35 58 84 / 0.08);
  color: #274260;
  font-size: 12px;
  font-weight: 700;
}

.module-chart {
  width: 100%;
  height: 320px;
}

.module-summary {
  display: grid;
  gap: 6px;
  color: #526578;
  line-height: 1.6;
  font-size: 13px;
}

.module-summary p,
.history-title {
  margin: 0;
}

.history-block {
  display: grid;
  gap: 8px;
}

.history-title {
  color: #22364a;
  font-size: 13px;
  font-weight: 700;
}

.history-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.history-item {
  padding: 6px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}

.history-item.limited {
  background: rgb(45 138 98 / 0.12);
  color: #2d8a62;
}

.history-item.non-limited {
  background: rgb(203 86 79 / 0.12);
  color: #cb564f;
}

@media (max-width: 960px) {
  .charts-view {
    grid-template-columns: 1fr;
  }
}
</style>
