<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { ElMessage } from 'element-plus'

import type { ManualRecordPayload } from '../../../shared/types'

type PoolOption = {
  value: string
  label: string
  itemType?: string
}

type ManualDialogInitial = Partial<ManualRecordPayload>

const props = defineProps<{
  modelValue: boolean
  mode: 'create' | 'edit'
  uid: string
  poolOptions: PoolOption[]
  initial?: ManualDialogInitial | null
  loading?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  submit: [payload: ManualRecordPayload]
}>()

const form = reactive({
  uid: '',
  gachaType: '',
  name: '',
  itemType: '角色',
  pulls: 80,
  date: '',
  isNonLimited: false,
  secondaryText: ''
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
})

const title = computed(() => (props.mode === 'edit' ? '编辑补录段' : '手动补录抽卡'))

const selectedPoolLabel = computed(() => {
  return props.poolOptions.find((item) => item.value === form.gachaType)?.label ?? form.gachaType
})

const inferItemType = (gachaType: string): string => {
  const option = props.poolOptions.find((item) => item.value === gachaType)
  if (option?.itemType) {
    return option.itemType
  }
  const label = option?.label ?? gachaType
  return /武器|光锥|音擎/.test(label) ? '武器' : '角色'
}

const formatDateInput = (value: string | undefined): string => {
  if (!value) {
    return ''
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10)
  }
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const fillForm = (): void => {
  const firstPool = props.poolOptions[0]
  const initial = props.initial ?? {}
  form.uid = initial.uid || props.uid || ''
  form.gachaType = initial.gachaType || firstPool?.value || ''
  form.name = initial.name || ''
  form.itemType = initial.itemType || inferItemType(form.gachaType)
  form.pulls = Number(initial.pulls || 80)
  form.date = formatDateInput(initial.date)
  form.isNonLimited = Boolean(initial.isNonLimited)
  form.secondaryText = (initial.secondaryItems ?? []).map((item) => item.name).join('\n')
}

const parseSecondaryItems = (): { name: string; itemType: string }[] => {
  return form.secondaryText
    .split(/\r?\n|[,，、/]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((name) => ({
      name,
      itemType: form.itemType
    }))
}

const handlePoolChange = (value: string): void => {
  form.itemType = inferItemType(value)
}

const handleSubmit = (): void => {
  if (!form.uid.trim()) {
    ElMessage.warning('请填写 UID')
    return
  }
  if (!form.gachaType.trim()) {
    ElMessage.warning('请填写卡池')
    return
  }
  if (!form.name.trim()) {
    ElMessage.warning('请填写最高级名称')
    return
  }
  if (!Number.isFinite(form.pulls) || form.pulls <= 0) {
    ElMessage.warning('抽数需要大于 0')
    return
  }

  emit('submit', {
    uid: form.uid.trim(),
    gachaType: form.gachaType.trim(),
    poolName: selectedPoolLabel.value,
    name: form.name.trim(),
    itemType: form.itemType,
    pulls: Number(form.pulls),
    date: form.date || undefined,
    isNonLimited: form.isNonLimited,
    secondaryItems: parseSecondaryItems()
  })
}

watch(
  () => props.modelValue,
  (next) => {
    if (next) {
      fillForm()
    }
  }
)

watch(
  () => props.poolOptions,
  () => {
    if (props.modelValue && !form.gachaType && props.poolOptions.length > 0) {
      fillForm()
    }
  },
  { deep: true }
)
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="title"
    width="620px"
    class="manual-record-dialog"
    :close-on-click-modal="false"
  >
    <div class="manual-form">
      <label class="field">
        <span>UID</span>
        <el-input v-model="form.uid" placeholder="UID" />
      </label>

      <label class="field">
        <span>卡池</span>
        <el-select
          v-model="form.gachaType"
          filterable
          placeholder="卡池"
          @change="handlePoolChange"
        >
          <el-option
            v-for="item in poolOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </label>

      <label class="field">
        <span>5星名称</span>
        <el-input v-model="form.name" placeholder="名称" />
      </label>

      <label class="field">
        <span>抽数</span>
        <el-input-number v-model="form.pulls" :min="1" :max="1000" controls-position="right" />
      </label>

      <label class="field">
        <span>类型</span>
        <el-segmented v-model="form.itemType" :options="['角色', '武器']" />
      </label>

      <label class="field">
        <span>日期</span>
        <el-date-picker
          v-model="form.date"
          type="date"
          value-format="YYYY-MM-DD"
          placeholder="可空"
        />
      </label>

      <label class="field switch-field">
        <span>是否歪</span>
        <el-switch v-model="form.isNonLimited" />
      </label>

      <label class="field secondary-field">
        <span>中间4星</span>
        <el-input
          v-model="form.secondaryText"
          type="textarea"
          :rows="4"
          placeholder="可空，多个名称用换行或逗号分隔"
        />
      </label>
    </div>

    <template #footer>
      <div class="dialog-actions">
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="loading" @click="handleSubmit">保存</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.manual-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.field {
  display: grid;
  gap: 8px;
}

.field span {
  color: #607487;
  font-size: 13px;
  font-weight: 700;
}

.field :deep(.el-input-number),
.field :deep(.el-select),
.field :deep(.el-date-editor) {
  width: 100%;
}

.switch-field {
  align-content: start;
}

.secondary-field {
  grid-column: 1 / -1;
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

@media (max-width: 720px) {
  .manual-form {
    grid-template-columns: 1fr;
  }
}
</style>
