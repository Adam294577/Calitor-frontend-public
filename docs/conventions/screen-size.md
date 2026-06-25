# 佳立特公司端 UX 規範(螢幕尺寸 + 字級)

公司在意的 Calitor-frontend UX 有兩個面向 — **螢幕尺寸**與**字級規範** — 兩者都會直接影響操作員當下觀感。動任何 UI 之前都應先檢查這兩條規範。

---

## 1. 螢幕尺寸:1366 × 833

佳立特公司內部使用的螢幕視窗尺寸為 **1366 × 833**(寬 × 高,扣除瀏覽器 chrome 後的可視區)。

**Why:** 這是公司現場實際使用的環境;高度 833 偏矮,搜尋/篩選區若沒壓緊,資料表只剩 2–3 列可看。歷史上已有 commit `55e8040`(style(reports): 6 個報表頁搜尋區跑版優化、放大資料區)為此修跑版。

**How to apply:**
- 設計或修改任何頁面版面、dialog、表格、列印模板時,以 1366×833 為 baseline 思考
- 縱向空間特別吃緊:搜尋/篩選區優先用 `flex` 壓 padding/gap、必要時把 N 排塞成 N-1 排
- 表格容器多用 `flex:1 + min-height:0` 而不是 `calc(100vh - <固定數>)`,避免在這個高度被夾爆
- 寬度 1366 下,90vw dialog 約 1230px,el-col span 安排要避免欄位文字換行
- 跑版抱怨幾乎都來自此尺寸 — 收到 UI 跑版回報時優先用此尺寸重現

---

## 2. 字級規範:用全域變數,別寫死

`src/assets/main.scss` 內定義了一組 CSS 變數,**所有列表/明細/dialog/表單字級都要從這組變數來**,不要在元件內 scoped 寫死(scoped 的 specificity 會比全域高、靜悄悄蓋掉專案規範,但客戶會立刻看出落差):

| 變數 | 值 | 用途 |
|---|---|---|
| `--calitor-list-font-size` | **18px** | 列表表格字 — 已在 `main.scss` 用 `:is(.os-table, .ar-table, .inv-table, .sales-table, .detail-table, .cs-table, .calitor-list-table)` 自動套用,新加表格 class 取這幾個之一就免設 |
| `--calitor-form-label-size` | 19px | dialog 表單 label |
| `--calitor-section-title-size` | 19px | dialog 區段標題 `.section-title` |
| `.summary-item` 慣例 | **17px** | 摘要卡片內金額列(`receivable-query.vue` 內既有) |

**Why:** 公司端操作員會直接比對「主列表 vs 彈窗明細」的字級落差。歷史 incident:`spec/0526/沖帳明細查詢` 雙擊明細彈窗最初給 14px,使用者立刻反映「明細的文字顯然太小」、「客戶並不滿意」。原因是 scoped `font-size: 14px` 蓋掉了全域 18px,純屬個人偏好。

**How to apply:**
- **不要**在元件 scoped style 寫 `font-size: 14px / 16px` 這類數值,除非有具體文件依據
- 新增 dialog 內的明細表時,table class 取 `.detail-table` / `.ar-table` 等既有名稱,**自動繼承** 18px
- 摘要列、金額列照 `.summary-item` 模式給 17px
- dialog 標題給 18px(對齊 list 字級,避免比內容字小的怪現象)
- 改字級前先 grep `--calitor-` 看現有變數,有就用、沒有就跟既有頁面慣例對齊,不要自創數字
- 收到「字太小/太大/不一致」回報 → 先檢查 scoped style 有沒有把變數蓋掉

---

## 為什麼合併寫

兩者都是「公司端使用者每次開頁面都會即時感受到」的 UX 規範,且修法路徑類似(都得從版面/字級系統一致性思考,而非單點調)。動任何 calitor 前端 UI 前,先過這兩關。
