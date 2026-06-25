# 列印字級規範

公司端使用者會直接拿紙本對照螢幕。列印是「最終交付物」,字級做小立刻被反映。動 `buildPrintHtml()` 或新增任何列印 HTML 前,以本表為 baseline。

---

## TL;DR — 列印字級表

以 `src/pages/shipments.vue` 的 `buildPrintHtml()`(line 740–805)為基準:

| 元素 / class | font-size | 用途 |
|---|---|---|
| `body` | **16px** | 列印 HTML 預設字級 |
| `.company` | **25px** | 公司名(頂部標題) |
| `.doc-type` | **20px** | 單據類型(出貨單 / 對帳單 / 進貨單 …) |
| `.header-grid` | **16px** | 表頭欄位資訊區(單號、客戶、日期 …) |
| `.data-table`(主表格) | **15px** | 預設主資料表 |
| `.data-table` 高密度欄位變體 | **13–14px** | 一列 ≥6 欄、含中文時可微縮,但**不可低於 13px** |
| 子註腳列(純說明) | **12px** | 主列下方的補充說明小字(例如「貨到請點收」這類純文字註腳) |
| **小計列**(中段彙總) | **≥ 主表 font-size** | 每筆/每段的小計(交易金額/折扣金額/應付金額等)— 是合計性質,**不可小於** 主表字級;若需強調可比 body 大 1–2px |
| 表格內標籤(顏色、尺碼欄等小欄) | **13px** | 出貨單既有慣例 |
| 合計列 / `.summary-line` / `.qty-total` | **18px** | 強調合計,需**比 body 大** |
| 簽名欄標籤 `.sig-label` | **18px** | 與合計列同級 |
| 備註 `.note` | **15px** | 頁尾備註,需易讀 |

**字型**: `font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif`

**紙張邊界**: `@page { size: A4; margin: 8mm 8mm; }` — **不可**設 `margin: 0`,會與印表機物理邊界衝突造成裁切。

---

## Why

**歷史 incident**:
- `receivable-query.vue` 原列印 body 11px / data-table 11px / 子備註 10px。使用者(adam 同仁)於 2026-05-28 反映「列印整體的字體都太小」,要求比照出貨單重做。
- 詳見 `spec/0528/對帳單字體/plan.md`。

**根因**:
- 全站 5 個列印頁(shipments / receivable-query / receivable-aging / gather / order-outstanding / purchase-record-query)各自在 `buildPrintHtml()` 內 inline `<style>`,**無共用 stylesheet、無規範**。
- 過往 `docs/conventions/screen-size.md` 只規範**螢幕字級**(`--calitor-list-font-size: 18px` 等),列印無守備。
- AI agent / 開發者寫列印 HTML 時,容易參考慣常的網頁列印 12–14px,實際紙本看起來明顯小,但寫時自己不會主動驗紙本。

**為什麼 baseline 是 `shipments.vue`**:
- 出貨單是公司每日列印量最大、最早穩定的列印單據,字級已經被使用者長期確認可接受。
- 直接複用其字級,新單據自動繼承「已驗收」的視覺。

---

## How to apply

1. **動 `buildPrintHtml()` / 新增列印頁前先讀本表**,以表中數值為 baseline。
2. **高密度欄位可微縮 1–2px**(例如一列 6 欄含「沖帳/應收」等中文):
   - 主表格從 15px 降到 14px 或 13px 可接受
   - **底線是 13px**,低於此會被反映「字太小」
3. **公司名 / 單據類型 / 合計列 / 簽名標籤強制比 body 大**,確保視覺層次。
4. **`@page` 一律給 `margin: 8mm 8mm`**(對齊 shipments.vue),避免邊界被印表機裁切;`@page margin: 0` **禁用**。
5. **不要在 `:root` 或主 app 的 CSS 變數裡定義列印字級** — 列印 HTML 通常寫進 iframe 獨立 document,無法繼承。直接在 inline `<style>` 內 px 寫死,複製本表數值即可。
6. **驗收方式**: 啟動 dev server → 進該頁面 → 按「列印」→ 在列印預覽彈窗目視對照本規範與 `shipments.vue` 既有列印結果。**不可只看螢幕**,字級與紙本感受落差大。

---

## 反面案例(避免重蹈)

`Calitor-frontend/src/pages/receivable-query.vue` 修正前(commit `<填修正前 ref>`):

```css
@page { size: A4; margin: 0; }                /* ❌ 邊界 0 */
body { ... font-size: 11px; }                  /* ❌ 比規範低 5px */
.header-grid { ... font-size: 11px; ... }      /* ❌ */
.data-table { ... font-size: 11px; }           /* ❌ */
.sub-row td { ... font-size: 10px; }           /* ❌ 小計列不可低於主表(此列其實是 mini-小計,該 ≥ data-table) */
.summary-grid { ... font-size: 11px; ... }     /* ❌ */
.qty-total { ... /* 無 font-size,繼承 11px */ }  /* ❌ 合計沒比 body 大 */
```

使用者反映「列印整體的字體都太小」,需整段重做。

---

## 正面參考

`Calitor-frontend/src/pages/shipments.vue` 的 `buildPrintHtml()`(line 740–805)— 字級結構即為本規範基準,可直接複製其 `<style>` block 改寫欄位 class 與資料即可。

---

## 跨頁處理(多頁列印)

當單一客戶/單據可能跨多頁,**不要靠瀏覽器自動分頁**,改用 JS 預分頁:

1. **預分頁理由**:
   - CSS `counter(page)` / `counter(pages)` 不會被瀏覽器列印引擎注入 DOM,「x / x 頁」要顯示在表頭就必須 JS 算
   - 跨頁時客戶 header 需重複(出現在每頁頂部);靠 CSS thead-repeat 雖然可以,但會喪失「每頁不同頁碼」的能力
   - 多列群組(同 shipment 的品項 + 小計列)不能被切半,單純 `tr { page-break-inside: avoid }` 不夠
2. **實作模式**(對齊 `shipments.vue` / `receivable-query.vue`):
   - 寫 `paginateXxx(rows, mode)` 把資料切成 pages 陣列;以 ~24 行/頁為安全值(14px 字 + padding)
   - 每頁產生一個 `<section class="cust-section">`,內含自己的客戶 header(含 `pageNum / totalPages`)+ 自己的 column thead + 該頁資料
   - footer(summary 區塊)只在每客戶最後一頁渲染
3. **群組原子性**:同一群組(如同 shipment 的品項列 + 小計列)包成一個 `<tbody class="xxx-group">`,加 CSS:
   ```css
   .data-table tbody.xxx-group { page-break-inside: avoid; break-inside: avoid; }
   ```
4. **頁碼位置**: header-grid 最末列保留一個 grid-cell `text-align: right` 顯示 `${pageNum} / ${totalPages} 頁`
5. **例外:單一群組 > 一頁**(極少數,例如單張單據有 70+ 個品項):
   - 不要強制 `break-inside: avoid` — 否則該 tbody 會整段被推到下一頁,前頁變空白
   - 改為對該 tbody 單獨加 `allow-split` class 並用 CSS `break-inside: auto` 蓋過,讓瀏覽器自然分頁
   - 該 section 的 customer header 自然只出現在第一張物理頁,後續頁面靠瀏覽器自動分頁(沒有 customer header)— 公司端可接受
   - `totalPages` 計算用 `estimatePhysicalPages = ceil(groupRows / ROWS_PER_PAGE)`,把 oversize section 算進去
   - 偵測條件:單一群組的列數 > `ROWS_PER_PAGE`
