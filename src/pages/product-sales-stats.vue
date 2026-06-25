<script setup>
import axios from 'axios'
import dayjs from 'dayjs'
import { getProductSalesStats } from '@/api/productSalesStats'
import { getProductCategories } from '@/api/masterData'
import { useExcelExport } from '@/hooks/useExcelExport'
import { today } from '@/utils/date'

const exportExcel = useExcelExport()

// === 搜尋條件 ===
// 區間欄位邏輯比照型號區間:留空表示不過濾,單獨填起即往後查找(>=),
// 單獨填迄即往前查找(<=)。後端用 UPPER(...) 做字典序區間。
const filterBranchFrom = ref('')
const filterBranchTo = ref('')
const filterBrandFrom = ref('')
const filterBrandTo = ref('')
const filterModelFrom = ref('')
const filterModelTo = ref('')
const filterVendorFrom = ref('')
const filterVendorTo = ref('')
// 日期/建檔區間:只有「迄」預設帶今天,「起」留空表示不過濾下限
const filterDateFrom = ref('')
const filterDateTo = ref(today())
const filterCreatedFrom = ref('')
const filterCreatedTo = ref(today())
const filterTxType = ref('all') // all | sell | shipment
const filterTradeType = ref('all') // all | purchase | consignment

// 類別 1~5 互斥(radio + 下拉「多選」),預設選類1
const filterCategoryLevel = ref(1)
const filterCategoryIds = ref([]) // 多選: 該級別下多個類別 ID
const categoryLists = ref({ 1: [], 2: [], 3: [], 4: [], 5: [] })

// 分組統計 radio
const groupBy = ref('model') // category | model | vendor | brand_category | branch

// 使用者點類別 radio (類1~5):清空已選 ID(級別變了原 ID 不對應)
function onCategoryLevelChange() {
  filterCategoryIds.value = []
}

// === 結果 ===
const loading = ref(false)
const rows = ref([])
const totalRow = ref(null)

// 上次搜尋成功時的篩選 snapshot,匯出時用這個(避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    branchFrom: filterBranchFrom.value,
    branchTo: filterBranchTo.value,
    brandFrom: filterBrandFrom.value,
    brandTo: filterBrandTo.value,
    modelFrom: filterModelFrom.value,
    modelTo: filterModelTo.value,
    vendorFrom: filterVendorFrom.value,
    vendorTo: filterVendorTo.value,
    dateFrom: filterDateFrom.value,
    dateTo: filterDateTo.value,
    createdFrom: filterCreatedFrom.value,
    createdTo: filterCreatedTo.value,
    txType: filterTxType.value,
    tradeType: filterTradeType.value,
    categoryLevel: filterCategoryLevel.value,
    categoryIds: [...filterCategoryIds.value],
  }
}

// === 載入類別下拉 ===
async function loadCategories() {
  const results = await Promise.allSettled([1, 2, 3, 4, 5].map((lv) => getProductCategories(lv, { page_size: 9999 })))
  for (let i = 0; i < 5; i++) {
    if (results[i].status === 'fulfilled') {
      categoryLists.value[i + 1] = results[i].value.Data || []
    }
  }
}

// === 欄位定義(隨 groupBy 變動) ===
const groupColumns = computed(() => {
  switch (groupBy.value) {
    case 'category':
      return [
        { label: '類別代號', key: 'key1' },
        { label: '類別名稱', key: 'key2' },
      ]
    case 'model':
      return [
        { label: '商品型號', key: 'key1' },
        { label: '類別名稱', key: 'key2' },
      ]
    case 'vendor':
      return [
        { label: '廠商代號', key: 'key1' },
        { label: '廠商名稱', key: 'key2' },
      ]
    case 'brand_category':
      return [
        { label: '品牌名稱', key: 'key1' },
        { label: '類別名稱', key: 'key2' },
      ]
    case 'branch':
      return [
        { label: '分店代號', key: 'key1' },
        { label: '分店名稱', key: 'key2' },
      ]
    default:
      return []
  }
})

const metricColumns = [
  { label: '數量', key: 'qty', isInt: true },
  { label: '應售金額', key: 'theory_amt', isInt: true },
  { label: '實售金額', key: 'actual_amt', isInt: true },
  { label: '比重', key: 'ratio_pct', isPct: true },
  { label: '銷售成本', key: 'cost_amt', isInt: true },
  { label: '銷售毛利', key: 'gross_profit', isInt: true },
  { label: '毛利率', key: 'margin_pct', isPct: true },
  { label: '折扣率', key: 'discount_pct', isPct: true },
]

function formatCell(row, col) {
  const v = row?.[col.key]
  if (v == null) return ''
  if (col.isPct) return Number(v).toFixed(2)
  return Number(v).toLocaleString()
}

// === 查詢 ===
async function handleSearch() {
  if (loading.value) return
  loading.value = true
  // await 前先清空,避免 v-loading overlay 蓋在舊資料上看起來像破圖
  rows.value = []
  totalRow.value = null
  try {
    const params = {
      group_by: groupBy.value,
      category_level: filterCategoryLevel.value,
      tx_type: filterTxType.value,
      trade_type: filterTradeType.value,
    }
    if (filterCategoryIds.value.length) params.category_ids = filterCategoryIds.value.join(',')
    if (filterBranchFrom.value) params.branch_code_from = filterBranchFrom.value
    if (filterBranchTo.value) params.branch_code_to = filterBranchTo.value
    if (filterBrandFrom.value) params.brand_code_from = filterBrandFrom.value
    if (filterBrandTo.value) params.brand_code_to = filterBrandTo.value
    if (filterModelFrom.value) params.model_code_from = filterModelFrom.value
    if (filterModelTo.value) params.model_code_to = filterModelTo.value
    if (filterVendorFrom.value) params.vendor_code_from = filterVendorFrom.value
    if (filterVendorTo.value) params.vendor_code_to = filterVendorTo.value
    if (filterDateFrom.value) params.date_from = filterDateFrom.value
    if (filterDateTo.value) params.date_to = filterDateTo.value
    if (filterCreatedFrom.value) params.created_on_from = filterCreatedFrom.value
    if (filterCreatedTo.value) params.created_on_to = filterCreatedTo.value

    const res = await getProductSalesStats(params)
    rows.value = res.Data?.rows || []
    totalRow.value = res.Data?.total || null
    lastFilters.value = snapshotFilters()
  } catch (err) {
    if (axios.isCancel(err)) return
    ElMessage.error(err.response?.data?.Message || '查詢失敗')
  } finally {
    loading.value = false
  }
}

// 切換分組:有資料時重打 API 拿新 group 資料。
// 類別 level/ids 不再 reset — 型號/廠商/分店 也可搭配任一層類別查詢。
watch(groupBy, () => {
  if (rows.value.length || totalRow.value) handleSearch()
})

function handleReset() {
  filterBranchFrom.value = ''
  filterBranchTo.value = ''
  filterBrandFrom.value = ''
  filterBrandTo.value = ''
  filterModelFrom.value = ''
  filterModelTo.value = ''
  filterVendorFrom.value = ''
  filterVendorTo.value = ''
  filterDateFrom.value = ''
  filterDateTo.value = today()
  filterCreatedFrom.value = ''
  filterCreatedTo.value = today()
  filterTxType.value = 'all'
  filterTradeType.value = 'all'
  filterCategoryLevel.value = 1
  filterCategoryIds.value = []
  rows.value = []
  totalRow.value = null
  lastFilters.value = null
}

// === 匯出條件摘要用 ===
function formatYmd(s) {
  if (!s) return ''
  const m = String(s).match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!m) return s
  return `${m[1]}/${m[2]}/${m[3]}`
}
function categoryNamesOf(level, ids) {
  if (!ids?.length) return ''
  const list = categoryLists.value[level] || []
  return ids
    .map((id) => {
      const c = list.find((x) => x.id === id)
      if (!c) return ''
      return c.code ? `${c.code} - ${c.name}` : c.name
    })
    .filter(Boolean)
    .join('、')
}
function txTypeLabel(v) {
  if (v === 'sell') return '銷貨'
  if (v === 'shipment') return '出貨'
  return '全部'
}
function tradeTypeLabel(v) {
  if (v === 'purchase') return '買斷'
  if (v === 'consignment') return '寄賣'
  return '全部'
}

// === Excel 匯出 ===
async function handleExport() {
  if (!rows.value.length) return

  const groupLabel =
    {
      category: '依類別',
      model: '依型號',
      vendor: '依廠商',
      brand_category: '依品牌類別',
      branch: '依分店',
    }[groupBy.value] || groupBy.value

  // 表頭 + 資料 + 合計
  const headers = [...groupColumns.value.map((c) => c.label), ...metricColumns.map((c) => c.label)]
  const dataRows = rows.value.map((r) => [
    ...groupColumns.value.map((c) => r[c.key] || ''),
    ...metricColumns.map((c) => {
      const v = r[c.key]
      if (v == null) return ''
      return c.isPct ? Number(v).toFixed(2) : Number(v)
    }),
  ])
  let footerRow = null
  if (totalRow.value) {
    footerRow = [
      '總計',
      ...new Array(groupColumns.value.length - 1).fill(''),
      ...metricColumns.map((c) => {
        const v = totalRow.value[c.key]
        if (v == null) return ''
        return c.isPct ? Number(v).toFixed(2) : Number(v)
      }),
    ]
  }

  // === 標題 + 搜尋條件區塊 ===
  const totalCols = headers.length
  const padTo = (arr) => {
    const a = arr.slice(0, totalCols)
    while (a.length < totalCols) a.push('')
    return a
  }
  const titleRow1 = '佳立特有限公司'
  const titleRow2 = `商品銷售統計(${groupLabel})`
  const todayStr = dayjs().format('YYYYMMDD')
  const titleRow3 = `製表日期:${todayStr}`

  // 讀「上次搜尋成功時」的 snapshot,避免改 UI 沒重搜就匯出造成條件 / 結果不一致
  const flt = lastFilters.value || snapshotFilters()
  const SEP = '    '
  const catNames = categoryNamesOf(flt.categoryLevel, flt.categoryIds)
  const filterGroups = [
    [
      `日期區間:${formatYmd(flt.dateFrom) || '—'} ~ ${formatYmd(flt.dateTo) || '—'}`,
      `建檔區間:${formatYmd(flt.createdFrom) || '—'} ~ ${formatYmd(flt.createdTo) || '—'}`,
    ],
    [`分店區間:${flt.branchFrom || '—'} ~ ${flt.branchTo || '—'}`, `品牌區間:${flt.brandFrom || '—'} ~ ${flt.brandTo || '—'}`],
    [`型號區間:${flt.modelFrom || '—'} ~ ${flt.modelTo || '—'}`, `廠商區間:${flt.vendorFrom || '—'} ~ ${flt.vendorTo || '—'}`],
    [`資料顯示:${txTypeLabel(flt.txType)}`, `出貨選項:${tradeTypeLabel(flt.tradeType)}`],
    [`類別篩選:類${flt.categoryLevel} ${catNames || '(全部)'}`],
  ]
  const filterLines = filterGroups.map((g) => g.join(SEP))

  const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]
  const offset = preRows.length

  const aoa = [...preRows, headers, ...dataRows, ...(footerRow ? [footerRow] : [])]

  const merges = preRows.map((_, r) => ({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } }))

  const center = { horizontal: 'center', vertical: 'middle' }
  const leftMiddle = { horizontal: 'left', vertical: 'middle' }
  const rowStyles = {
    0: { font: { name: '微軟正黑體', size: 16, bold: true }, alignment: center, height: 24 },
    1: { font: { name: '微軟正黑體', size: 16, bold: true }, alignment: center, height: 24 },
    2: { font: { name: '微軟正黑體', size: 11 }, alignment: center, height: 18 },
  }
  for (let i = 0; i < filterLines.length; i++) {
    rowStyles[3 + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: leftMiddle, height: 18 }
  }
  rowStyles[offset] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
  const dataStart = offset + 1
  for (let i = 0; i < dataRows.length; i++) {
    rowStyles[dataStart + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: center }
  }
  if (footerRow) {
    rowStyles[dataStart + dataRows.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
  }

  const freeze = { rows: offset + 1 }
  // 欄寬:key1(型號/代號)較窄、key2(名稱)較寬;metric 統一中等寬
  // metricColumns 順序:數量 / 應售金額 / 實售金額 / 比重 / 銷售成本 / 銷售毛利 / 毛利率 / 折扣率
  const colWidths = [16, 22, 8, 12, 12, 8, 12, 12, 8, 8]
  const ts = dayjs().format('YYYYMMDD_HHmmss')
  await exportExcel(aoa, `商品銷售統計_${groupLabel}_${ts}`, { sheetName: '商品銷售統計', merges, rowStyles, freeze, colWidths })
}

onMounted(() => {
  loadCategories()
})
</script>

<template>
  <div class="page-sales-stats">
    <h2 class="page-title">商品銷售統計</h2>

    <!-- 搜尋區 -->
    <el-card shadow="never" class="filter-card">
      <!-- 第 1 排:分店 / 品牌 / 日期 -->
      <el-row :gutter="10" class="filter-row">
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">分店區間</span>
            <div class="range-input">
              <el-input v-model="filterBranchFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterBranchTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">品牌區間</span>
            <div class="range-input">
              <el-input v-model="filterBrandFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterBrandTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">日期區間</span>
            <div class="range-input">
              <el-input v-model="filterDateFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterDateTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
      </el-row>

      <!-- 第 2 排:型號 / 廠商 / 建檔 -->
      <el-row :gutter="10" class="filter-row">
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">型號區間</span>
            <div class="range-input">
              <el-input v-model="filterModelFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterModelTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">廠商區間</span>
            <div class="range-input">
              <el-input v-model="filterVendorFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterVendorTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">建檔區間</span>
            <div class="range-input">
              <el-input v-model="filterCreatedFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterCreatedTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
      </el-row>

      <!-- 第 3 排:分組統計 (5 顆 radio + label 在 1366 視窗下需獨佔整排,避免擠壓) -->
      <el-row :gutter="10" class="filter-row">
        <el-col :span="24">
          <div class="filter-item">
            <span class="filter-label">分組統計</span>
            <el-radio-group v-model="groupBy" size="default" class="nowrap-radio">
              <el-radio value="category">依類別</el-radio>
              <el-radio value="model">依型號</el-radio>
              <el-radio value="vendor">依廠商</el-radio>
              <el-radio value="brand_category">依品牌類別</el-radio>
              <el-radio value="branch">依分店</el-radio>
            </el-radio-group>
          </div>
        </el-col>
      </el-row>

      <!-- 第 4 排:資料顯示 + 出貨選項 -->
      <el-row :gutter="10" class="filter-row">
        <el-col :span="12">
          <div class="filter-item">
            <span class="filter-label">資料顯示</span>
            <el-radio-group v-model="filterTxType" size="default" class="nowrap-radio">
              <el-radio value="all">全部</el-radio>
              <el-radio value="sell">銷貨</el-radio>
              <el-radio value="shipment">出貨</el-radio>
            </el-radio-group>
          </div>
        </el-col>
        <el-col :span="12">
          <div class="filter-item">
            <span class="filter-label">出貨選項</span>
            <el-radio-group v-model="filterTradeType" size="default" class="nowrap-radio">
              <el-radio value="all">全部</el-radio>
              <el-radio value="purchase">買斷</el-radio>
              <el-radio value="consignment">寄賣</el-radio>
            </el-radio-group>
          </div>
        </el-col>
      </el-row>

      <!-- 第 4 排:類別篩選 (多選下拉) + 按鈕(靠右) -->
      <div class="filter-row category-row-wrapper">
        <div class="filter-item category-item">
          <span class="filter-label">類別篩選</span>
          <el-radio-group v-model="filterCategoryLevel" class="category-level" @change="onCategoryLevelChange">
            <el-radio v-for="i in 5" :key="`lv-${i}`" :value="i">類{{ i }}</el-radio>
          </el-radio-group>
          <el-select
            v-model="filterCategoryIds"
            multiple
            collapse-tags
            collapse-tags-tooltip
            placeholder="(全部)"
            clearable
            filterable
            class="category-select"
          >
            <el-option v-for="cat in categoryLists[filterCategoryLevel]" :key="cat.id" :label="`${cat.code} - ${cat.name}`" :value="cat.id" />
          </el-select>
        </div>
        <div class="btn-row-inline">
          <el-button type="primary" :loading="loading" @click="handleSearch">查詢</el-button>
          <el-button :disabled="loading" @click="handleReset">清除</el-button>
          <el-button type="success" :disabled="loading || !rows.length" @click="handleExport">匯出 Excel</el-button>
        </div>
      </div>
    </el-card>

    <!-- 結果表 -->
    <div
      v-loading="loading"
      element-loading-text="搜尋中…"
      class="table-wrapper"
      :class="{ 'table-wrapper--loading': loading && !rows.length && !totalRow }"
    >
      <table v-if="rows.length || totalRow" class="stats-table">
        <thead>
          <tr>
            <th v-for="col in groupColumns" :key="`gh-${col.key}`" class="col-text">{{ col.label }}</th>
            <th v-for="col in metricColumns" :key="`mh-${col.key}`" class="col-num">{{ col.label }}{{ col.isPct ? ' %' : '' }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in rows" :key="`r-${idx}`">
            <td v-for="col in groupColumns" :key="`g-${idx}-${col.key}`" class="col-text">{{ row[col.key] }}</td>
            <td v-for="col in metricColumns" :key="`m-${idx}-${col.key}`" class="col-num">{{ formatCell(row, col) }}</td>
          </tr>
        </tbody>
        <tfoot v-if="totalRow">
          <tr class="total-row">
            <td class="col-text">總計</td>
            <td v-for="i in groupColumns.length - 1" :key="`tg-${i}`" class="col-text" />
            <td v-for="col in metricColumns" :key="`tm-${col.key}`" class="col-num">{{ formatCell(totalRow, col) }}</td>
          </tr>
        </tfoot>
      </table>
      <el-empty v-else-if="!loading" description="尚無資料(請輸入查詢條件後按「查詢」)" />
    </div>
  </div>
</template>

<style scoped>
.page-sales-stats {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.page-title {
  margin: 0 0 12px;
  font-weight: 600;
}

.filter-card {
  margin-bottom: 16px;
}

.filter-card :deep(.el-card__body) {
  padding: 16px;
}

.filter-row {
  margin-bottom: 10px;
}

.filter-row:last-child {
  margin-bottom: 0;
}

/* label 與 input 同一排:水平排版 */
.filter-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.filter-label {
  color: #606266;
  white-space: nowrap;
  flex-shrink: 0;
}

.range-input {
  display: flex;
  gap: 6px;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.range-input :deep(.el-input) {
  flex: 1;
  min-width: 0;
}

.range-sep {
  color: #999;
}

/* 第 3 排 radio 不換行 */
.nowrap-radio {
  flex-wrap: nowrap !important;
  white-space: nowrap;
}
.nowrap-radio :deep(.el-radio) {
  margin-right: 12px;
}
.nowrap-radio :deep(.el-radio:last-child) {
  margin-right: 0;
}

/* 第 3 排:資料顯示/出貨選項/按鈕 — flex 排版 */
.third-row {
  display: flex;
  align-items: center;
  gap: 24px;
  flex-wrap: wrap;
}

/* 第 4 排:類別篩選佔大部分 + 按鈕靠右 */
.category-row-wrapper {
  display: flex;
  align-items: center;
  gap: 16px;
}

.category-item {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
}

.category-level {
  flex-shrink: 0;
}

.category-select {
  flex: 1;
  min-width: 200px;
  max-width: 480px;
}

.btn-row-inline {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-left: auto;
}

.group-bar {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 12px;
  padding: 10px 16px;
  background: #fafafa;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
}

.group-label {
  font-weight: 600;
  color: #606266;
}

.table-wrapper {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  position: relative;
}
.table-wrapper--loading {
  min-height: 200px;
}

.stats-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  white-space: nowrap;
}

.stats-table th,
.stats-table td {
  padding: 8px 10px;
  border: 1px solid #e8e8e8;
}

.stats-table thead th {
  background: #fafafa;
  font-weight: 600;
  text-align: center;
  position: sticky;
  top: 0;
  z-index: 1;
  box-shadow: 0 1px 0 #e8e8e8;
}

.col-text {
  text-align: left;
}

.col-num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.total-row td {
  background: #f5f5f5;
  font-weight: 700;
  border-top: 2px solid #999;
  position: sticky;
  bottom: 0;
  z-index: 1;
}
</style>
