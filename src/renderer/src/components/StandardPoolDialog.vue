<script setup lang="ts">
import { Check, Refresh, Search } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import type { CatalogCharacter, CatalogWeapon, StandardPoolConfig } from '../../../shared/types'

const props = defineProps<{
  modelValue: boolean
  characters: CatalogCharacter[]
  weapons: CatalogWeapon[]
  selected: StandardPoolConfig
  loading?: boolean
  saving?: boolean
  updatedAt?: number
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  refresh: []
  save: [value: StandardPoolConfig]
}>()
const tab = ref<'characters' | 'weapons'>('characters')
const query = ref('')
const draft = ref<StandardPoolConfig>({ characters: [], weapons: [] })
const selectedSet = computed(
  () => new Set(tab.value === 'characters' ? draft.value.characters : draft.value.weapons)
)
const list = computed(() => {
  const source = tab.value === 'characters' ? props.characters : props.weapons
  const keyword = query.value.trim().toLowerCase()
  return keyword ? source.filter((item) => item.name.toLowerCase().includes(keyword)) : source
})
const updatedText = computed(() =>
  props.updatedAt ? new Date(props.updatedAt).toLocaleString() : '尚未更新'
)
const toggle = (name: string): void => {
  const key = tab.value
  const next = new Set(draft.value[key])
  next.has(name) ? next.delete(name) : next.add(name)
  draft.value = { ...draft.value, [key]: [...next] }
}
const save = (): void => {
  emit('save', {
    characters: [...draft.value.characters],
    weapons: [...draft.value.weapons]
  })
}
watch(
  () => props.modelValue,
  (visible) => {
    if (visible) {
      query.value = ''
      draft.value = {
        characters: [...props.selected.characters],
        weapons: [...props.selected.weapons]
      }
    }
  },
  { immediate: true }
)
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    width="920px"
    class="roster-dialog"
    :close-on-click-modal="false"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #header>
      <div class="heading">
        <div>
          <span>OFF-BANNER ROSTER</span>
          <h2>调整常驻池</h2>
        </div>
        <div class="counts">
          <b>{{ draft.characters.length }}</b> 角色 <i>/</i> <b>{{ draft.weapons.length }}</b> 武器
        </div>
      </div>
    </template>
    <div class="toolbar">
      <el-segmented
        v-model="tab"
        :options="[
          { label: '常驻角色', value: 'characters' },
          { label: '常驻武器', value: 'weapons' }
        ]"
      />
      <el-input v-model="query" clearable placeholder="搜索名称" :prefix-icon="Search" />
      <span>目录更新：{{ updatedText }}</span>
      <el-button :icon="Refresh" plain :loading="loading" @click="emit('refresh')"
        >立即更新</el-button
      >
    </div>
    <div v-loading="loading" class="grid" :class="{ weapons: tab === 'weapons' }">
      <button
        v-for="item in list"
        :key="item.id"
        class="card"
        :class="{
          selected: selectedSet.has(item.name),
          weapon: tab === 'weapons'
        }"
        @click="toggle(item.name)"
      >
        <img :src="item.pic" :alt="item.name" loading="lazy" />
        <em v-if="selectedSet.has(item.name)"
          ><el-icon><Check /></el-icon
        ></em>
      </button>
      <el-empty v-if="!loading && list.length === 0" description="没有匹配项目" />
    </div>
    <template #footer
      ><div class="footer">
        <div>
          <el-button @click="emit('update:modelValue', false)">取消</el-button
          ><el-button type="primary" :loading="saving" @click="save">保存配置</el-button>
        </div>
      </div></template
    >
  </el-dialog>
</template>

<style scoped>
.heading,
.toolbar,
.footer {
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
.counts {
  color: #7d8c99;
  font-size: 12px;
}
.counts b {
  color: #203448;
  font-size: 25px;
}
.counts i {
  margin: 0 8px;
  color: #c9cfcc;
}
.toolbar {
  display: grid;
  grid-template-columns: 220px minmax(180px, 1fr) auto auto;
  margin-bottom: 14px;
  color: #7a8b9b;
  font-size: 11px;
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
}
.card.weapon {
  aspect-ratio: 279/99;
}
.card img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: grayscale(0.8) saturate(0.3);
  opacity: 0.54;
  transition: 0.18s;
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
.card.selected img {
  filter: none;
  opacity: 1;
}
.footer {
  justify-content: flex-end;
}
</style>
