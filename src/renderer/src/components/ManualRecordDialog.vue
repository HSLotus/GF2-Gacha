<script setup lang="ts">
import { ArrowRight } from '@element-plus/icons-vue'
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'

import type {
  CatalogCharacter,
  CatalogWeapon,
  ManualRecordPayload,
  StandardPoolConfig
} from '../../../shared/types'
import CatalogItemPickerDialog from './CatalogItemPickerDialog.vue'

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
  characters: CatalogCharacter[]
  weapons: CatalogWeapon[]
  standardPool: StandardPoolConfig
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
  date: ''
})
const pickerVisible = ref(false)

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
})

const title = computed(() => (props.mode === 'edit' ? '编辑补录段' : '手动补录抽卡'))

const selectedPoolLabel = computed(() => {
  return props.poolOptions.find((item) => item.value === form.gachaType)?.label ?? form.gachaType
})

const selectedPool = computed(() => props.poolOptions.find((item) => item.value === form.gachaType))

const isStandardPool = computed(() => form.gachaType === '1')
const fixedItemType = computed(() => selectedPool.value?.itemType)
const selectableItems = computed(() => {
  if (form.itemType === '武器') {
    const allowed = new Set(props.standardPool.weapons)
    return isStandardPool.value
      ? props.weapons.filter((item) => allowed.has(item.name))
      : props.weapons
  }
  const allowed = new Set(props.standardPool.characters)
  return isStandardPool.value
    ? props.characters.filter((item) => allowed.has(item.name))
    : props.characters
})
const selectedItem = computed(() => selectableItems.value.find((item) => item.name === form.name))
const pickerTitle = computed(() =>
  isStandardPool.value ? `选择常驻${form.itemType}` : `选择5星${form.itemType}`
)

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
}

const handlePoolChange = (value: string): void => {
  const nextType = props.poolOptions.find((item) => item.value === value)?.itemType
  if (nextType) form.itemType = nextType
  form.name = ''
}

const handleItemTypeChange = (): void => {
  form.name = ''
}

const selectItem = (item: CatalogCharacter | CatalogWeapon): void => {
  form.name = item.name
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
    ElMessage.warning(`请选择5星${form.itemType}`)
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
    date: form.date || undefined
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

      <label class="field item-field">
        <span>5星{{ form.itemType }}</span>
        <button type="button" class="item-select" @click="pickerVisible = true">
          <span v-if="selectedItem">{{ selectedItem.name }}</span>
          <span v-else class="placeholder">点击打开{{ form.itemType }}列表</span>
          <el-icon><ArrowRight /></el-icon>
        </button>
      </label>

      <label class="field">
        <span>抽数</span>
        <el-input-number v-model="form.pulls" :min="1" :max="1000" controls-position="right" />
      </label>

      <label v-if="!fixedItemType" class="field">
        <span>类型</span>
        <el-segmented
          v-model="form.itemType"
          :options="['角色', '武器']"
          @change="handleItemTypeChange"
        />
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
    </div>

    <template #footer>
      <div class="dialog-actions">
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="loading" @click="handleSubmit">保存</el-button>
      </div>
    </template>

    <CatalogItemPickerDialog
      v-model="pickerVisible"
      :title="pickerTitle"
      :item-type="form.itemType as '角色' | '武器'"
      :items="selectableItems"
      :selected-name="form.name"
      @select="selectItem"
    />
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

.item-select {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  width: 100%;
  height: var(--el-component-size, 32px);
  padding: 0 12px;
  border: 0;
  border-radius: var(--el-border-radius-base, 4px);
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-blank);
  box-shadow: 0 0 0 1px var(--el-border-color) inset;
  text-align: left;
  cursor: pointer;
  transition: box-shadow var(--el-transition-duration);
}
.item-select:hover {
  box-shadow: 0 0 0 1px var(--el-color-primary) inset;
}
.item-select > span {
  color: inherit;
  font-size: var(--el-font-size-base, 14px);
  font-weight: 400;
  white-space: nowrap;
}
.item-select .placeholder {
  color: var(--el-text-color-placeholder);
  font-weight: 400;
}
.item-select .el-icon {
  color: var(--el-text-color-placeholder);
  font-size: 14px;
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
