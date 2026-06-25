# Calitor Frontend

Vue 3 + Vite 前端專案，服飾／零售業 ERP 後台的前端 SPA，後端為獨立 Go API。

> 本 repo 為作品集公開版本，環境設定已移除，請複製 `.env.example` 自行配置（見「環境設定」）。

## 技術棧

- [Vue 3](https://vuejs.org/) — 前端框架
- [Vite 7](https://vite.dev/) — 建構工具
- [Element Plus](https://element-plus.org/) — UI 元件庫（自動按需匯入）
- [UnoCSS](https://unocss.dev/) — 原子化 CSS 引擎
- [Pinia](https://pinia.vuejs.org/) — 狀態管理
- [Vue Router](https://router.vuejs.org/) + [vite-plugin-pages](https://github.com/hannoeru/vite-plugin-pages) — 檔案式路由
- [unplugin-auto-import](https://github.com/unplugin/unplugin-auto-import) / [unplugin-vue-components](https://github.com/unplugin/unplugin-vue-components) — 自動匯入 API 與元件
- [Vue DevTools](https://devtools-next.vuejs.org/) — 開發偵錯工具

## 環境需求

- Node.js 20+
- pnpm

## 環境設定

```bash
# 複製範本為對應環境檔（已被 .gitignore），並填入後端 API 位址
cp .env.example .env.development
# 編輯 VITE_API_BASE_URL 指向你的後端，例如 http://localhost:8002
```

## 開發啟動

```bash
# 安裝依賴
pnpm install

# 啟動開發伺服器 (port 5173)
pnpm dev

# 打包
pnpm build

# 預覽打包結果
pnpm preview
```

## Docker 啟動

```bash
# 建構映像
docker build -t calitor-frontend .

# 啟動容器
docker run -p 5173:5173 calitor-frontend
```

## 目錄結構說明

`@` alias 對應 `./src`，可在匯入時使用：

```js
import Foo from '@/components/Foo.vue'
```
