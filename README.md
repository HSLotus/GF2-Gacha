# GF2 Gacha

独立的《少女前线 2：追放》Windows 抽卡记录工具。数据、Token、图鉴缓存和常驻池配置均保存在本机。

## 开发

```powershell
npm install
npm run dev
```

## 验证与打包

```powershell
npm run lint
npm run typecheck
npm test
npm run build:win
```

数据库位于 Electron `userData` 目录下的 `gf2-gacha.sqlite`。备份文件不包含 Token 或可重新获取的图鉴缓存。
