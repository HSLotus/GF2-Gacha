<script setup lang="ts">
import { Coffee, Loading } from '@element-plus/icons-vue'
import { computed } from 'vue'

type ProgressEvent = Record<string, unknown>

const props = defineProps<{
  visible: boolean
  taskId: string
  events: ProgressEvent[]
  percent: number
  indeterminate: boolean
  typeNameMap?: Record<string, string>
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
}>()

const priorityOrder = ['301', '302', '500', '11', '12', '21', '22', '200', '1', '2', '100']

const isLogMode = computed(() => Object.keys(props.typeNameMap ?? {}).length === 0)

const recentEvents = computed(() => {
  const list = Array.isArray(props.events) ? props.events : []
  return list.slice(Math.max(0, list.length - 10))
})

const steps = computed(() => {
  if (isLogMode.value) {
    return []
  }

  const typeNameMap = props.typeNameMap ?? {}
  const keys = Object.keys(typeNameMap).sort((left, right) => {
    const leftIndex = priorityOrder.indexOf(left)
    const rightIndex = priorityOrder.indexOf(right)
    if (leftIndex !== -1 && rightIndex !== -1) {
      return leftIndex - rightIndex
    }
    if (leftIndex !== -1) {
      return -1
    }
    if (rightIndex !== -1) {
      return 1
    }
    return left.localeCompare(right)
  })

  const list = [
    {
      id: 'user-info',
      label: '获取角色信息',
      status: props.events.length > 0 ? 'finished' : 'waiting',
      count: null as number | null
    }
  ]

  keys.forEach((key) => {
    const doneEvent = props.events.find(
      (event) =>
        (String(event.event ?? '') === 'typeDone' && String(event.typeId ?? '') === key) ||
        (String(event.event ?? '') === 'categoryDone' && String(event.categoryId ?? '') === key)
    )
    const startEvent = props.events.find(
      (event) =>
        (String(event.event ?? '') === 'typeStart' && String(event.typeId ?? '') === key) ||
        (String(event.event ?? '') === 'categoryStart' && String(event.categoryId ?? '') === key) ||
        (String(event.event ?? '') === 'pageFetched' && String(event.categoryId ?? '') === key)
    )

    list.push({
      id: key,
      label: `获取${typeNameMap[key]}记录`,
      status: doneEvent ? 'finished' : startEvent ? 'process' : 'waiting',
      count: doneEvent ? Number(doneEvent.count ?? 0) : null
    })
  })

  const allTypesDone = keys.every((key) =>
    props.events.some(
      (event) =>
        (String(event.event ?? '') === 'typeDone' && String(event.typeId ?? '') === key) ||
        (String(event.event ?? '') === 'categoryDone' && String(event.categoryId ?? '') === key)
    )
  )
  const completed = props.events.some((event) => String(event.event ?? '') === 'completed')

  list.push({
    id: 'generating',
    label: '正在生成数据',
    status: completed ? 'finished' : allTypesDone ? 'process' : 'waiting',
    count: null
  })

  return list
})

const closeDialog = (): void => {
  emit('update:visible', false)
}
</script>

<template>
  <el-dialog
    :model-value="visible"
    width="500px"
    class="gacha-progress-dialog"
    :show-close="false"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    append-to-body
    align-center
    @update:model-value="emit('update:visible', $event)"
  >
    <div v-if="!isLogMode" class="steps-mode">
      <div class="hero">
        <div class="icon-badge">
          <el-icon :size="24"><Coffee /></el-icon>
        </div>
        <h3>正在获取抽卡记录</h3>
        <el-icon
          v-if="!steps.every((step) => step.status === 'finished')"
          class="loading-icon is-loading"
        >
          <Loading />
        </el-icon>
      </div>

      <div class="steps-list">
        <div v-for="step in steps" :key="step.id" class="step-item">
          <div class="step-row">
            <span class="step-label">
              {{ step.label }}
              <span v-if="step.count !== null">（新增 {{ step.count }}）</span>
            </span>
            <span class="step-status" :class="step.status">
              {{
                step.status === 'finished' ? '完成' : step.status === 'process' ? '进行中' : '等待'
              }}
            </span>
          </div>
          <div class="step-bar">
            <div class="step-bar-inner" :class="step.status" />
          </div>
        </div>
      </div>
    </div>

    <div v-else class="log-mode">
      <div class="log-header">
        <h3>抓取任务进度</h3>
        <p>Task ID: {{ taskId || '-' }}</p>
      </div>

      <el-progress :percentage="percent" :indeterminate="indeterminate" status="success" />

      <div class="log-list">
        <div
          v-for="(event, index) in recentEvents"
          :key="`${index}-${String(event.event ?? '')}`"
          class="log-row"
        >
          <code>{{ String(event.event ?? 'event') }}</code>
          <span v-if="event.event === 'pageFetched'">
            {{ event.categoryId ? `分类 ${event.categoryId}` : `类型 ${event.typeId}` }} 第
            {{ event.page }} 页，{{ event.pageCount }} 条
          </span>
          <span v-else-if="event.event === 'categoryStart'">
            开始分类 {{ event.categoryName || event.categoryId }}
          </span>
          <span v-else-if="event.event === 'categoryDone'"
            >分类 {{ event.categoryId }} 完成，共 {{ event.count }} 条</span
          >
          <span v-else-if="event.event === 'typeDone'"
            >类型 {{ event.typeId }} 完成，共 {{ event.count }} 条</span
          >
          <span v-else-if="event.event === 'start'">初始化...</span>
        </div>
      </div>

      <div class="log-actions">
        <el-button @click="closeDialog">关闭</el-button>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.steps-mode,
.log-mode {
  padding: 8px 6px 12px;
}

.hero {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 10px;
  margin-bottom: 26px;
}

.icon-badge {
  width: 54px;
  height: 54px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  background: #223347;
  color: #fff;
  box-shadow: 0 12px 24px rgb(34 51 71 / 0.18);
}

.hero h3 {
  margin: 0;
  color: #1f3144;
  font-size: 20px;
}

.loading-icon {
  position: absolute;
  top: -6px;
  right: 96px;
  color: #60758b;
}

.steps-list {
  display: grid;
  gap: 14px;
}

.step-item {
  display: grid;
  gap: 6px;
}

.step-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
}

.step-label {
  color: #24374c;
  font-weight: 600;
}

.step-status {
  font-size: 13px;
}

.step-status.finished {
  color: #224a3b;
  font-weight: 700;
}

.step-status.process {
  color: #80562b;
}

.step-status.waiting {
  color: #9aa9b8;
}

.step-bar {
  height: 8px;
  border-radius: 999px;
  background: #edf2f7;
  overflow: hidden;
}

.step-bar-inner {
  height: 100%;
  width: 0;
  transition: width 0.3s ease;
}

.step-bar-inner.finished {
  width: 100%;
  background: linear-gradient(90deg, #2d6d54 0%, #4b8f73 100%);
}

.step-bar-inner.process {
  width: 100%;
  background: repeating-linear-gradient(45deg, #d0a46d, #d0a46d 10px, #b37c40 10px, #b37c40 20px);
  background-size: 200% 100%;
  animation: progress-stripe 1s linear infinite;
}

.log-header {
  display: grid;
  gap: 4px;
  margin-bottom: 16px;
}

.log-header h3,
.log-header p {
  margin: 0;
}

.log-header h3 {
  color: #1f3144;
}

.log-header p {
  color: #728497;
  font-size: 13px;
}

.log-list {
  margin-top: 16px;
  max-height: 240px;
  overflow: auto;
  display: grid;
  gap: 8px;
}

.log-row {
  display: grid;
  gap: 2px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #f7f9fc;
  border: 1px solid #e1e8ef;
  font-size: 13px;
  color: #56697d;
}

.log-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

@keyframes progress-stripe {
  from {
    background-position: 0 0;
  }

  to {
    background-position: 28px 0;
  }
}
</style>
