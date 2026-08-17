<script setup lang="ts">
import { Check, Search } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import type { CatalogCharacter, CatalogWeapon } from '../../../shared/types'

type CatalogItem = CatalogCharacter | CatalogWeapon

const props = defineProps<{
  modelValue: boolean
  title: string
  itemType: '角色' | '武器'
  items: CatalogItem[]
  selectedName?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  select: [item: CatalogItem]
}>()

const query = ref('')
const visibleItems = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return keyword
    ? props.items.filter((item) => item.name.toLowerCase().includes(keyword))
    : props.items
})

const choose = (item: CatalogItem): void => {
  emit('select', item)
  emit('update:modelValue', false)
}

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) query.value = ''
  }
)
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    width="920px"
    class="catalog-picker-dialog"
    append-to-body
    :close-on-click-modal="false"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #header>
      <div class="heading">
        <div>
          <span>HANDBOOK SELECTOR</span>
          <h2>{{ title }}</h2>
        </div>
        <b>{{ visibleItems.length }} {{ itemType }}</b>
      </div>
    </template>

    <div class="toolbar">
      <el-input v-model="query" clearable placeholder="搜索名称" :prefix-icon="Search" />
      <span>从图鉴中选择一项</span>
    </div>

    <div class="grid" :class="{ weapons: itemType === '武器' }">
      <button
        v-for="item in visibleItems"
        :key="item.id"
        type="button"
        class="card"
        :class="{ selected: selectedName === item.name, weapon: itemType === '武器' }"
        :title="item.name"
        @click="choose(item)"
      >
        <img :src="item.pic" :alt="item.name" loading="lazy" />
        <em v-if="selectedName === item.name">
          <el-icon><Check /></el-icon>
        </em>
      </button>
      <el-empty v-if="visibleItems.length === 0" description="没有可选择的项目" />
    </div>
  </el-dialog>
</template>

<style scoped>
.heading,
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.heading span {
  color: #cb624a;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.18em;
}
.heading h2 {
  margin: 4px 0 0;
  color: #203448;
  font:
    700 26px/1 'Bahnschrift SemiCondensed',
    'Microsoft YaHei';
}
.heading > b {
  color: #607487;
  font-size: 13px;
}
.toolbar {
  justify-content: flex-start;
  margin-bottom: 14px;
  color: #7a8b9b;
  font-size: 11px;
}
.toolbar :deep(.el-input) {
  width: min(360px, 70%);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(116px, 1fr));
  gap: 10px;
  min-height: 300px;
  max-height: 490px;
  padding: 4px;
  overflow: auto;
}
.grid.weapons {
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  align-content: start;
}
.card {
  position: relative;
  aspect-ratio: 198/278;
  overflow: hidden;
  padding: 0;
  border: 1px solid #d9e0e5;
  border-radius: 10px;
  background: #e8ecee;
  cursor: pointer;
  box-shadow: 0 6px 15px rgb(37 55 73/0.06);
  transition:
    transform 0.18s,
    border-color 0.18s,
    box-shadow 0.18s;
}
.card.weapon {
  aspect-ratio: 279/99;
}
.card:hover {
  transform: translateY(-2px);
  border-color: #d16a4f;
  box-shadow: 0 10px 22px rgb(37 55 73/0.12);
}
.card img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.card.weapon img {
  object-fit: contain;
}
.card em {
  position: absolute;
  top: 7px;
  right: 7px;
  display: grid;
  width: 25px;
  height: 25px;
  place-items: center;
  border: 2px solid white;
  border-radius: 50%;
  color: white;
  background: #d15f45;
}
.card.selected {
  border-color: #d16a4f;
  box-shadow: 0 8px 20px rgb(190 83 58/0.2);
}
</style>
