<script setup lang="ts">
import { Close, Minus, FullScreen } from '@element-plus/icons-vue'

const minimize = (): Promise<void> => window.gf2.window.minimize()
const maximize = (): Promise<boolean> => window.gf2.window.toggleMaximize()
const close = (): Promise<void> => window.gf2.window.close()
</script>

<template>
  <header class="window-bar">
    <div class="brand">
      <span class="brand-mark">G2</span>
      <div><b>GF2 GACHA</b><small>抽卡记录工作台</small></div>
    </div>
    <div class="drag-space"><span>ELMO CLOUD · LOCAL ARCHIVE</span></div>
    <div class="window-actions">
      <button aria-label="最小化" @click="minimize">
        <el-icon><Minus /></el-icon>
      </button>
      <button aria-label="最大化" @click="maximize">
        <el-icon><FullScreen /></el-icon>
      </button>
      <button class="close" aria-label="关闭" @click="close">
        <el-icon><Close /></el-icon>
      </button>
    </div>
  </header>
</template>

<style scoped>
.window-bar {
  height: 64px;
  display: flex;
  align-items: center;
  border-bottom: 1px solid #dbe1da;
  background: rgb(248 250 245 / 0.94);
  box-shadow: 0 8px 28px rgb(39 57 47 / 0.06);
  -webkit-app-region: drag;
}
.brand {
  width: 270px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 18px;
}
.brand-mark {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  color: #f7fff9;
  background: #234f42;
  font:
    900 13px/1 'Bahnschrift',
    'Microsoft YaHei';
  letter-spacing: 0.04em;
  clip-path: polygon(0 0, 100% 0, 100% 72%, 72% 100%, 0 100%);
}
.brand div {
  display: grid;
  line-height: 1.1;
}
.brand b {
  color: #203a31;
  font:
    800 14px/1 'Bahnschrift SemiCondensed',
    'Microsoft YaHei';
  letter-spacing: 0.08em;
}
.brand small {
  margin-top: 5px;
  color: #87938d;
  font-size: 10px;
  letter-spacing: 0.14em;
}
.drag-space {
  flex: 1;
  color: #a4aea8;
  font:
    600 9px/1 'Bahnschrift',
    'Microsoft YaHei';
  letter-spacing: 0.22em;
  text-align: center;
}
.window-actions {
  height: 100%;
  display: flex;
  -webkit-app-region: no-drag;
}
.window-actions button {
  width: 48px;
  border: 0;
  color: #607069;
  background: transparent;
  cursor: pointer;
}
.window-actions button:hover {
  background: #e9eee8;
}
.window-actions .close:hover {
  color: white;
  background: #c44f45;
}
</style>
