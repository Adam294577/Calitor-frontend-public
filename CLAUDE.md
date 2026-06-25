# Calitor Frontend - Vite + Vue 3 Agent

## Project Overview
Calitor 前端專案，基於 Vite 6 + Vue 3 的 SPA 應用。

## Tech Stack
- **Build Tool**: Vite 6
- **Framework**: Vue 3 (Composition API, `<script setup>`)
- **Styling**: UnoCSS (Tailwind-compatible) + SCSS + Element Plus
- **Router**: Vue Router 4 (Hash mode)
- **State**: Pinia (auto-imported)
- **Linting**: Stylelint(ESLint 已於 2026-05-26 移除,理由見 `spec/0526/Calitor前端拆ESLint/plan.md`)
- **Formatter**: Prettier (single quotes, semicolons)

## Architecture

### File-based Routing
- 使用 `vite-plugin-pages`，頁面放在 `src/pages/` 目錄下自動生成路由
- `src/pages/index.vue` -> `/`
- `src/pages/about.vue` -> `/about`
- `src/pages/users/[id].vue` -> `/users/:id`
- Router 設定在 `src/router/index.js`

### Auto Import
- **API Auto Import** (`unplugin-auto-import`): vue, vue-router, pinia 的 API 自動導入，無需手動 import
  - `ref`, `computed`, `watch`, `onMounted` 等可直接使用
  - `useRouter()`, `useRoute()` 可直接使用
  - `defineStore()` 可直接使用
  - 自訂 composables 放在 `src/composables/` 自動導入
  - 型別宣告生成在 `src/auto-imports.ts`
- **Component Auto Import** (`unplugin-vue-components`): `src/components/` 下的 .vue 元件自動註冊
  - Element Plus 元件透過 resolver 自動按需導入
  - 型別宣告生成在 `src/auto-components.ts`

### Element Plus
- 使用 `unplugin-vue-components` 的 `ElementPlusResolver` 按需自動導入
- 使用 `unplugin-auto-import` 的 `ElementPlusResolver` 自動導入 API (如 ElMessage, ElNotification)
- 直接在 template 中使用 `<el-button>`, `<el-table>` 等即可，無需手動 import
- SCSS 變數整合：可透過 vite.config.js 的 css.preprocessorOptions 自訂 Element Plus 主題

### UnoCSS
- 配置檔: `uno.config.ts`
- 預設: presetUno, presetAttributify, presetIcons, presetTypography
- 支援 `@apply` 指令 (transformerDirectives)
- 支援分組語法 `hover:(bg-red text-white)` (transformerVariantGroup)
- Dark mode: 使用 `.app-dark` class 切換
- 自訂 shortcuts 已定義 (flex-center, card, btn 等)
- 自訂 breakpoints: mobile(480), tablet(768), laptop(1024), desktop(1280), widescreen(1536)
- 色彩系統: CSS 變數定義在 `src/assets/_variable.scss`

### Styling
- 全域樣式: `src/assets/main.scss`
- CSS 變數: `src/assets/_variable.scss` (primary, gray, surface 色系)
- CSS Reset: `@unocss/reset/tailwind.css`
- 基礎字體大小: 14px (<=1024px 時 13px)

## Key Directories
```
src/
  assets/         # SCSS 全域樣式與變數
  components/     # 自動導入的 Vue 元件
  composables/    # 自動導入的組合式函數
  pages/          # 檔案路由頁面
  router/         # Router 設定
  stores/         # Pinia stores (建議)
```

## Development Commands
```bash
npm run dev       # 開發伺服器
npm run build     # 生產建置
npm run preview   # 預覽建置結果
npm test          # Vitest watch mode (開發中反覆改測試用)
npm run test:run  # Vitest 一次跑完 (CI / commit 前用)
```

> 本專案 lockfile 為 pnpm,實務上請用 `pnpm run test:run`,但 script 名沿用 npm 慣用。

## Testing

### 工具與位置
- **框架**:Vitest 4 + @vue/test-utils 2 + happy-dom
- **設定檔**:`vitest.config.js`(獨立於 vite.config.js,共用 `@` → `src` alias)
- **測試環境**:happy-dom(輕量,比 jsdom 快;若需要瀏覽器 API 才走它)
- **測試檔位置**:**集中在 `tests/` 獨立資料夾**(不與 src 混雜),內部目錄結構 mirror `src/`:
  - `tests/utils/<被測檔名>.test.js` 對應 `src/utils/<被測檔名>.js`
  - `tests/pages/<被測檔名>.test.js` 對應 `src/pages/<被測檔名>.vue` 或相關 helper
  - `tests/composables/...`、`tests/components/...` 依此類推
- **import 規則**:測試檔用 `@/` alias 引被測模組(例 `import { foo } from '@/utils/foo.js'`),不要用相對路徑跨資料夾
- **掃描範圍**:`tests/**/*.{test,spec}.{js,ts}`
- **globals**:`describe`/`it`/`expect`/`beforeEach` 等已開 globals,**不必每檔 import**(對齊本專案 `unplugin-auto-import` 風格)

### Commit 前必做
所有 commit 前**依序**執行,任一步失敗或結束碼非 0,**不可 commit**:

1. **`pnpm run format`** — 跑 Prettier 重排 `src/`,把格式改動跟業務邏輯改動**分開** commit(先 format-only commit,再實作 commit)。
   - 動機:過去長期沒在 commit 前 run formatter,累積到後來一次跑會吐出幾十個檔的純格式 diff(本檔生效前最近一次:34 檔、+690/-932 行),review 時雜訊蓋過真正改動。
   - 若 working tree 已混了業務改動,先 `git stash` → `pnpm run format` → 若有變動就單獨 commit「style: prettier」→ `git stash pop` 繼續實作。
2. **`pnpm run test:run`** — Vitest 全綠才可 commit。

### 新增 / 修改邏輯時的測試要求
- **純函式 / 純資料轉換 (`src/utils/*.js`)**:必須附對應 `.test.js`,涵蓋正常輸入、邊界值(空陣列、null、極端值)、與已知會踩雷的歷史 case
- **Composable (`src/composables/*.js`)**:若有非 reactive 純邏輯部分,優先抽出可測函式
- **元件 (`src/components/**.vue` / `src/pages/**.vue`)**:若邏輯複雜到難以手測(例如本次「列印單號」這種隱藏條件式),把核心邏輯抽純函式再測;component-level test 用 `@vue/test-utils` 的 `mount` / `shallowMount`
- **Bug fix**:必須附**先紅後綠**的 regression test(即:測試應該在 bug 還沒修時 fail,修完後 pass)

### 範例
參考 `tests/utils/modelCodeSort.test.js`(自然序排序、空 code 處理、stable sort)。

## Coding Conventions
- 使用 `<script setup>` 語法
- 單引號, 分號結尾
- Arrow function 不強制括號
- Vue template 中 self-closing HTML tags
- 樣式優先使用 UnoCSS utility classes
- 複雜元件用 Element Plus
- 佈局/排版用 UnoCSS
- 元件命名: PascalCase 檔名, kebab-case 使用

## Notes
- `src/auto-imports.ts` 和 `src/auto-components.ts` 是自動生成的，不要手動編輯
- node_modules 使用 npm (有 package-lock.json)

## Project Conventions

公司端 UX 與資料慣例規範,由 Claude 與人類開發者共同遵循。動 UI 前必讀:

- @docs/conventions/screen-size.md — 螢幕尺寸 1366×833、全域字級變數(`--calitor-list-font-size` 18px 等)
- @docs/conventions/print-font-size.md — 列印字級規範(以 `shipments.vue` 為基準:body 16 / table 15 / 合計 18 / `@page margin: 8mm 8mm`)— 動 `buildPrintHtml()` 必讀
