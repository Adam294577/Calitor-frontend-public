<script setup>
import axios from 'axios'
import dayjs from 'dayjs'
import { getProductSalesSummary } from '@/api/productSalesSummary'
import { getProductCategories } from '@/api/masterData'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useExcelExport } from '@/hooks/useExcelExport'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'

const exportExcel = useExcelExport()
const optionsStore = useOptionsStore()
const { customersBind, vendorsBind } = useOptionsBindings()

const MIN_SIZE_COLS = 16

// === Filter 條件 ===
const filterVendorIds = ref([])
const filterCategoryIds = ref({ 1: null, 2: null, 3: null, 4: null, 5: null })
const filterBranchIds = ref([])
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterBrandCodeFrom = ref('')
const filterBrandCodeTo = ref('')
const filterDateFrom = ref('')
const filterDateTo = ref(dayjs().format('YYYYMMDD'))
const txType = ref('all')
const tradeType = ref('all')
const showStockPoint = ref(false)
// rows 載入時的「拆庫點」狀態:勾選 checkbox 後不立即重整表頭,等下次查詢生效後才切;
// 避免使用者勾選後在舊的彙總資料上看到不存在的庫點欄位。
const rowsHasBranch = ref(false)

// === 下拉選項 ===
const vendorOptions = computed(() => optionsStore.vendors || [])
// 廠商下拉:code 前綴優先,輸入 54 時 540/541 排在 054/154 前
const { displayed: displayedVendors, filterMethod: vendorFilterMethod, onVisibleChange: onVendorVisibleChange } = useCodeQueryFilter(vendorOptions)
const categoryLists = ref({ 1: [], 2: [], 3: [], 4: [], 5: [] })
// 店櫃區間:所有 visible 客戶皆可選(下拉與表格庫點欄一律顯示 customer.code,不再以
// branch_code 識別庫點。對齊「商品銷售統計」依分店的反查邏輯,sell_store / ship_store
// 兩種字串會在後端 store_lookup 統一回 customer.code)。
const branchOptions = computed(() => optionsStore.customers || [])
// 店櫃下拉:code 前綴優先,輸入 01 時 01 排在 0D001/0S001 前
const {
  displayed: displayedBranchOptions,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchOptions)

// === 資料 ===
const rows = ref([])
const loading = ref(false)
const searched = ref(false)
const total = computed(() => rows.value.length)

// 上次搜尋成功時的篩選 snapshot,匯出時用這個(避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    vendorIds: [...filterVendorIds.value],
    categoryIds: { ...filterCategoryIds.value },
    branchIds: [...filterBranchIds.value],
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    brandCodeFrom: filterBrandCodeFrom.value,
    brandCodeTo: filterBrandCodeTo.value,
    dateFrom: filterDateFrom.value,
    dateTo: filterDateTo.value,
    txType: txType.value,
    tradeType: tradeType.value,
  }
}

// === Active row：決定尺碼表頭 ===
const activeRowIndex = ref(null)
const activeSizeOptions = computed(() => {
  if (activeRowIndex.value === null || !rows.value[activeRowIndex.value]) return []
  return rows.value[activeRowIndex.value].size_options || []
})
const sizeColCount = computed(() => Math.max(MIN_SIZE_COLS, activeSizeOptions.value.length))
const sizeColIdxs = computed(() => Array.from({ length: sizeColCount.value }, (_, i) => i))

function onRowClick(_row, idx) {
  activeRowIndex.value = idx
}

// 同 inventory.vue 規則:用 row 自己的 size_options[colIdx],qty 不會因 active row 段碼切換而位移
// header 跟著 active 列變,但每列的數字永遠停在自己段碼對應的固定格
function sizeQty(row, sizeMap, colIdx) {
  const rowOpt = (row.size_options || [])[colIdx]
  if (!rowOpt || !sizeMap) return ''
  return sizeMap[String(rowOpt.id)] || ''
}

async function loadOptions() {
  // 個別容錯:任一 endpoint 沒權限不應拖垮其他下拉
  // 廠商 / 客戶走 optionsStore (per-resource loading + 失敗自動重抓);分類仍維持 page-local
  const [, , c1, c2, c3, c4, c5] = await Promise.allSettled([
    optionsStore.ensureVendors(),
    optionsStore.ensureCustomers(),
    getProductCategories(1),
    getProductCategories(2),
    getProductCategories(3),
    getProductCategories(4),
    getProductCategories(5),
  ])
  const catRes = [c1, c2, c3, c4, c5]
  for (let i = 0; i < 5; i++) {
    if (catRes[i].status === 'fulfilled') categoryLists.value[i + 1] = catRes[i].value.Data || []
  }
}

function buildParams() {
  const params = {
    tx_type: txType.value,
    trade_type: tradeType.value,
  }
  if (filterVendorIds.value.length) params.vendor_ids = filterVendorIds.value.join(',')
  for (let i = 1; i <= 5; i++) {
    if (filterCategoryIds.value[i]) params[`category${i}_ids`] = String(filterCategoryIds.value[i])
  }
  if (filterBranchIds.value.length) params.branch_ids = filterBranchIds.value.join(',')
  if (filterModelCodeFrom.value.trim()) params.model_code_from = filterModelCodeFrom.value.trim()
  if (filterModelCodeTo.value.trim()) params.model_code_to = filterModelCodeTo.value.trim()
  if (filterBrandCodeFrom.value.trim()) params.brand_code_from = filterBrandCodeFrom.value.trim()
  if (filterBrandCodeTo.value.trim()) params.brand_code_to = filterBrandCodeTo.value.trim()
  if (filterDateFrom.value) params.date_from = filterDateFrom.value
  if (filterDateTo.value) params.date_to = filterDateTo.value
  if (showStockPoint.value) params.group_by_branch = 1
  return params
}

async function handleSearch() {
  if (loading.value) return
  loading.value = true
  searched.value = true
  activeRowIndex.value = null
  rows.value = []
  try {
    const res = await getProductSalesSummary(buildParams())
    rows.value = res.Data?.rows || []
    rowsHasBranch.value = showStockPoint.value
    lastFilters.value = snapshotFilters()
    if (rows.value.length > 0) activeRowIndex.value = 0
  } catch (err) {
    if (axios.isCancel(err)) return
    ElMessage.error(err.response?.data?.Message || '搜尋失敗')
  } finally {
    loading.value = false
  }
}

function handleReset() {
  filterVendorIds.value = []
  filterCategoryIds.value = { 1: null, 2: null, 3: null, 4: null, 5: null }
  filterBranchIds.value = []
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterBrandCodeFrom.value = ''
  filterBrandCodeTo.value = ''
  filterDateFrom.value = ''
  filterDateTo.value = dayjs().format('YYYYMMDD')
  txType.value = 'all'
  tradeType.value = 'all'
  showStockPoint.value = false
  rowsHasBranch.value = false
  rows.value = []
  activeRowIndex.value = null
  searched.value = false
  lastFilters.value = null
}

function formatMoney(v) {
  if (v == null) return ''
  return Math.round(Number(v)).toLocaleString()
}

// 本頁合計(分頁狀態下只計算當前頁可視列)
const pageTotals = computed(() => {
  const t = { stock_total: 0, sell_qty: 0, sell_amount: 0 }
  for (const r of rows.value) {
    t.stock_total += Number(r.stock_total) || 0
    t.sell_qty += Number(r.sell_qty) || 0
    t.sell_amount += Number(r.sell_amount) || 0
  }
  return t
})

// === 匯出條件摘要用 ===
function formatYmd(s) {
  if (!s) return ''
  const m = String(s).match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!m) return s
  return `${m[1]}/${m[2]}/${m[3]}`
}
function vendorNameOf(id) {
  const v = vendorOptions.value.find((x) => x.id === id)
  if (!v) return ''
  return v.code ? `${v.code} ${v.short_name || v.name}` : v.short_name || v.name
}
function branchNameOf(id) {
  const c = branchOptions.value.find((x) => x.id === id)
  if (!c) return ''
  return c.code ? `${c.code} ${c.short_name || c.name}` : c.short_name || c.name
}
function categoryNameOf(level, id) {
  const cat = (categoryLists.value[level] || []).find((c) => c.id === id)
  if (!cat) return ''
  return cat.code ? `${cat.code} - ${cat.name}` : cat.name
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

async function handleExport() {
  if (!rows.value.length) {
    ElMessage.warning('沒有可匯出的資料')
    return
  }

  // 收集 distinct size groups(首見順序),用 BE 回傳的 size_group_code 分組;
  // size_options 的 IDs 作為 fallback(若 BE 還沒回 code)
  const sizeOptsKey = (opts) => (opts || []).map((o) => o.id).join(',')
  const groupOrder = []
  const groupOpts = new Map()
  for (const r of rows.value) {
    const key = r.size_group_code || sizeOptsKey(r.size_options)
    if (!key || groupOpts.has(key)) continue
    groupOrder.push(key)
    groupOpts.set(key, r.size_options || [])
  }
  if (!groupOrder.length) {
    groupOrder.push('')
    groupOpts.set('', [])
  }
  const groupCodeByKey = new Map()
  for (const r of rows.value) {
    const key = r.size_group_code || sizeOptsKey(r.size_options)
    if (key && !groupCodeByKey.has(key)) groupCodeByKey.set(key, r.size_group_code || '')
  }
  const maxGroupLen = Math.max(0, ...Array.from(groupOpts.values()).map((o) => o.length))
  const cols = Math.max(MIN_SIZE_COLS, maxGroupLen)

  const padLabels = (opts) => {
    const arr = (opts || []).slice(0, cols).map((o) => o?.label || '')
    while (arr.length < cols) arr.push('')
    return arr
  }
  const cellQty = (rowOpts, sizeMap, colIdx) => {
    const o = (rowOpts || [])[colIdx]
    if (!o || !sizeMap) return ''
    const v = sizeMap[String(o.id)]
    return v ? v : ''
  }

  // groupByBranch 時最左插入「庫點」欄;其他列位整體往右位移 1
  const hasBranch = rowsHasBranch.value
  const branchLead = hasBranch ? ['庫點'] : []
  const leadEmpty = hasBranch ? [''] : []
  const leftCols = 3 + (hasBranch ? 1 : 0) // 庫點? + 商品型號 + 品名 + 碼

  // Top row:[庫點?] | 商品型號 | 品名 | 碼 | 庫存 (跨 cols+1 欄) | 銷售 (跨 cols+2 欄)
  const topRow = [...branchLead, '商品型號', '品名', '碼', '庫存']
  for (let i = 0; i < cols; i++) topRow.push('')
  topRow.push('銷售')
  for (let i = 0; i < cols + 1; i++) topRow.push('')

  const stockColStart = leftCols
  const stockColEnd = stockColStart + cols // 合計 + cols sizes
  const sellColStart = stockColEnd + 1
  const sellColEnd = sellColStart + 1 + cols // 銷量 + 金額 + cols sizes

  // 段碼 header rows(N 行 stacked 在頂部;對齊 inventory C411 + 訂貨/採購 pattern)
  // 第 1 列:[庫點?] | 商品型號 | 品名 | 碼 | '合計' + g1.labels + '銷量' + '金額' + g1.labels (for sell)
  // 第 k 列(k>=2):[庫點?] | 空 | 空 | 空 | 空 + gK.labels + 空 + 空 + gK.labels(合計/銷量/金額 透過 merge 跨多列)
  // 碼欄寫該組的 size_group_code,跟資料列的「碼」欄一致(各組各一個 code)
  const N = groupOrder.length
  const groupHeaderRows = groupOrder.map((key, i) => {
    const labels = padLabels(groupOpts.get(key))
    const code = groupCodeByKey.get(key) || ''
    if (i === 0) {
      return [...leadEmpty, '', '', code, '合計', ...labels, '銷量', '金額', ...labels]
    }
    return [...leadEmpty, '', '', code, '', ...labels, '', '', ...labels]
  })

  // Data rows(原順序,不再依 group 分區);加「碼」欄顯示 row 的 size_group_code
  const dataRows = rows.value.map((r) => {
    const branchCell = hasBranch ? [r.branch_code || ''] : []
    const arr = [...branchCell, r.model_code, r.name_spec, r.size_group_code || '', r.stock_total]
    for (let i = 0; i < cols; i++) arr.push(cellQty(r.size_options, r.stock_sizes, i))
    arr.push(r.sell_qty, Math.round(Number(r.sell_amount) || 0))
    for (let i = 0; i < cols; i++) arr.push(cellQty(r.size_options, r.sell_sizes, i))
    return arr
  })

  // 總計列(本頁合計);庫點/碼欄留空
  const totalRow = [...leadEmpty, '總計', '', '', pageTotals.value.stock_total]
  for (let i = 0; i < cols; i++) totalRow.push('')
  totalRow.push(pageTotals.value.sell_qty, Math.round(pageTotals.value.sell_amount || 0))
  for (let i = 0; i < cols; i++) totalRow.push('')

  // === 標題 + 搜尋條件區塊(置頂,merge 整列) ===
  const totalCols = topRow.length
  const padTo = (arr) => {
    const a = arr.slice(0, totalCols)
    while (a.length < totalCols) a.push('')
    return a
  }
  const titleRow1 = '佳立特有限公司'
  const titleRow2 = hasBranch ? '商品銷售總表(依庫點)' : '商品銷售總表'
  const todayStr = dayjs().format('YYYYMMDD')
  const titleRow3 = `製表日期:${todayStr}`

  // 讀「上次搜尋成功時」的 snapshot,避免改 UI 沒重搜就匯出造成條件 / 結果不一致
  const flt = lastFilters.value || snapshotFilters()
  const SEP = '    '
  const filterGroups = [
    [
      `日期區間:${formatYmd(flt.dateFrom) || '—'} ~ ${formatYmd(flt.dateTo) || '—'}`,
      `統計類型:${txTypeLabel(flt.txType)}`,
      `交易型態:${tradeTypeLabel(flt.tradeType)}`,
    ],
    [`型號:${flt.modelCodeFrom || '—'} ~ ${flt.modelCodeTo || '—'}`, `品牌:${flt.brandCodeFrom || '—'} ~ ${flt.brandCodeTo || '—'}`],
    [`廠商:${flt.vendorIds.length ? flt.vendorIds.map(vendorNameOf).filter(Boolean).join('、') : '全部'}`],
    [`店櫃區間:${flt.branchIds.length ? flt.branchIds.map(branchNameOf).filter(Boolean).join('、') : '全部'}`],
  ]
  // 類別 1~5:有選的才放,2 個一列
  const catSelected = []
  for (let i = 1; i <= 5; i++) {
    if (flt.categoryIds[i]) {
      catSelected.push(`類別${i}:${categoryNameOf(i, flt.categoryIds[i])}`)
    }
  }
  for (let i = 0; i < catSelected.length; i += 2) {
    filterGroups.push(catSelected.slice(i, i + 2))
  }
  const filterLines = filterGroups.map((g) => g.join(SEP))

  const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]
  const offset = preRows.length

  const aoa = [...preRows, topRow, ...groupHeaderRows, ...dataRows, totalRow]

  // Merges(原表格 merges 全部 +offset)
  // - topRow 庫存 / 銷售 橫向 merge(永遠)
  // - 庫點(若有)、商品型號 / 品名 跨整個 header(topRow + N 段碼列);碼欄不 merge(各段碼列顯示該組 code)
  // - N>1 時:合計 / 銷量 / 金額 在第一段碼列上,合併跨 N 段碼列(rows 1..N)
  const tableMerges = [
    { s: { r: 0, c: stockColStart }, e: { r: 0, c: stockColEnd } },
    { s: { r: 0, c: sellColStart }, e: { r: 0, c: sellColEnd } },
  ]
  for (let c = 0; c < leftCols - 1; c++) {
    tableMerges.push({ s: { r: 0, c }, e: { r: N, c } })
  }
  if (N > 1) {
    tableMerges.push({ s: { r: 1, c: stockColStart }, e: { r: N, c: stockColStart } })
    tableMerges.push({ s: { r: 1, c: sellColStart }, e: { r: N, c: sellColStart } })
    tableMerges.push({ s: { r: 1, c: sellColStart + 1 }, e: { r: N, c: sellColStart + 1 } })
  }
  const preMerges = preRows.map((_, r) => ({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } }))
  const merges = [...preMerges, ...tableMerges.map((m) => ({ s: { r: m.s.r + offset, c: m.s.c }, e: { r: m.e.r + offset, c: m.e.c } }))]

  // 凍結 preRows + topRow + N 段碼列;左側固定 [庫點?] + 商品型號 + 品名 + 碼
  const freeze = { rows: offset + 1 + N, cols: leftCols }

  // 整張表水平/垂直置中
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
  // 表格區
  rowStyles[offset] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center, height: 24 }
  for (let i = 1; i <= N; i++) {
    rowStyles[offset + i] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
  }
  for (let i = 0; i < dataRows.length; i++) {
    rowStyles[offset + 1 + N + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: center }
  }
  rowStyles[offset + 1 + N + dataRows.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

  const colWidths = [...(hasBranch ? [8] : []), 14, 22, 5, 8, ...Array(cols).fill(5), 8, 12, ...Array(cols).fill(5)]
  const fileName = `商品銷售總表_${dayjs().format('YYYYMMDD_HHmmss')}`
  await exportExcel(aoa, fileName, { sheetName: '商品銷售總表', merges, freeze, rowStyles, colWidths })
}

onMounted(loadOptions)
</script>

<template>
  <div class="page-sales-summary">
    <h2 class="page-title">商品銷售總表</h2>

    <!-- 搜尋區 -->
    <el-card shadow="never" class="filter-card">
      <el-row :gutter="10" class="filter-row">
        <el-col :span="4">
          <div class="filter-label">廠商</div>
          <el-select
            v-model="filterVendorIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :filter-method="vendorFilterMethod"
            @visible-change="onVendorVisibleChange"
            placeholder="全部"
            class="w-full"
            v-bind="vendorsBind"
          >
            <el-option v-for="v in displayedVendors" :key="v.id" :label="`${v.code} - ${v.short_name || v.name}`" :value="v.id" />
          </el-select>
        </el-col>
        <el-col :span="4">
          <div class="filter-label">店櫃區間</div>
          <el-select
            v-model="filterBranchIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :filter-method="branchFilterMethod"
            @visible-change="onBranchVisibleChange"
            placeholder="全部"
            class="w-full"
            v-bind="customersBind"
          >
            <el-option v-for="c in displayedBranchOptions" :key="c.id" :label="`${c.code} - ${c.short_name || c.name}`" :value="c.id" />
          </el-select>
        </el-col>
        <el-col :span="5">
          <div class="filter-label">型號</div>
          <div class="range-input">
            <el-input v-model="filterModelCodeFrom" clearable @keyup.enter="handleSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterModelCodeTo" clearable @keyup.enter="handleSearch" />
          </div>
        </el-col>
        <el-col :span="5">
          <div class="filter-label">品牌</div>
          <div class="range-input">
            <el-input v-model="filterBrandCodeFrom" clearable @keyup.enter="handleSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterBrandCodeTo" clearable @keyup.enter="handleSearch" />
          </div>
        </el-col>
        <el-col :span="6">
          <div class="filter-label">日期區間</div>
          <div class="range-input">
            <el-input v-model="filterDateFrom" placeholder="起 YYYYMMDD" clearable @keyup.enter="handleSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterDateTo" placeholder="迄 YYYYMMDD" clearable @keyup.enter="handleSearch" />
          </div>
        </el-col>
      </el-row>

      <el-row :gutter="10" class="filter-row">
        <el-col v-for="i in 5" :key="`cat-${i}`" :span="4">
          <div class="filter-label">類別{{ i }}</div>
          <el-select v-model="filterCategoryIds[i]" placeholder="全部" clearable filterable class="w-full">
            <el-option v-for="cat in categoryLists[i]" :key="cat.id" :label="`${cat.code} - ${cat.name}`" :value="cat.id" />
          </el-select>
        </el-col>
      </el-row>

      <div class="filter-inline-row">
        <span class="inline-label">統計類型</span>
        <el-radio-group v-model="txType" size="default" class="inline-radio">
          <el-radio value="all"> 全部 </el-radio>
          <el-radio value="sell"> 銷貨 </el-radio>
          <el-radio value="shipment"> 出貨 </el-radio>
        </el-radio-group>
        <span class="inline-divider"></span>
        <span class="inline-label">交易型態</span>
        <el-radio-group v-model="tradeType" size="default" class="inline-radio">
          <el-radio value="all"> 全部 </el-radio>
          <el-radio value="purchase"> 買斷 </el-radio>
          <el-radio value="consignment"> 寄賣 </el-radio>
        </el-radio-group>
        <span class="inline-divider"></span>
        <el-checkbox v-model="showStockPoint" size="default" class="inline-checkbox">顯示庫點</el-checkbox>
        <div class="inline-action">
          <el-button type="primary" @click="handleSearch"> 查詢 </el-button>
          <el-button @click="handleReset"> 清除 </el-button>
          <el-button type="success" :disabled="!rows.length" @click="handleExport"> 匯出 Excel </el-button>
        </div>
      </div>
    </el-card>

    <!-- 表格區 -->
    <div class="table-meta">共 {{ total }} 筆</div>

    <div v-loading="loading" element-loading-text="搜尋中…" class="table-wrapper" :class="{ 'table-wrapper--loading': loading && !rows.length }">
      <table v-if="rows.length" class="sales-table">
        <thead>
          <tr>
            <th v-if="rowsHasBranch" class="col-branch" rowspan="2">庫點</th>
            <th class="col-model" rowspan="2">商品型號</th>
            <th class="col-name" rowspan="2">品名</th>
            <th class="col-size-group" rowspan="2">碼</th>
            <th :colspan="sizeColCount + 1" class="group-header">庫存</th>
            <th :colspan="sizeColCount + 2" class="group-header">銷售</th>
          </tr>
          <tr>
            <th class="col-qty">合計</th>
            <th v-for="ci in sizeColIdxs" :key="`sh-${ci}`" class="col-size">
              {{ activeSizeOptions[ci]?.label || '' }}
            </th>
            <th class="col-qty">銷量</th>
            <th class="col-amt">金額</th>
            <th v-for="ci in sizeColIdxs" :key="`slh-${ci}`" class="col-size">
              {{ activeSizeOptions[ci]?.label || '' }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, idx) in rows"
            :key="`${row.product_id}-${row.branch_code || ''}`"
            :class="{ 'row-active': activeRowIndex === idx }"
            @click="onRowClick(row, idx)"
          >
            <td v-if="rowsHasBranch" class="col-branch">
              {{ row.branch_code || '' }}
            </td>
            <td class="col-model">
              {{ row.model_code }}
            </td>
            <td class="col-name">
              {{ row.name_spec }}
            </td>
            <td class="col-size-group">
              {{ row.size_group_code || '' }}
            </td>
            <td class="col-qty">
              {{ row.stock_total || '' }}
            </td>
            <td v-for="ci in sizeColIdxs" :key="`s-${idx}-${ci}`" class="col-size">
              {{ sizeQty(row, row.stock_sizes, ci) }}
            </td>
            <td class="col-qty">
              {{ row.sell_qty || '' }}
            </td>
            <td class="col-amt">
              {{ formatMoney(row.sell_amount) }}
            </td>
            <td v-for="ci in sizeColIdxs" :key="`sl-${idx}-${ci}`" class="col-size">
              {{ sizeQty(row, row.sell_sizes, ci) }}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="total-row">
            <td v-if="rowsHasBranch" class="col-branch" />
            <td class="col-model">總計</td>
            <td class="col-name" />
            <td class="col-size-group" />
            <td class="col-qty">{{ pageTotals.stock_total ? pageTotals.stock_total.toLocaleString() : '' }}</td>
            <td v-for="ci in sizeColIdxs" :key="`tf-st-${ci}`" class="col-size" />
            <td class="col-qty">{{ pageTotals.sell_qty ? pageTotals.sell_qty.toLocaleString() : '' }}</td>
            <td class="col-amt">{{ formatMoney(pageTotals.sell_amount) }}</td>
            <td v-for="ci in sizeColIdxs" :key="`tf-sl-${ci}`" class="col-size" />
          </tr>
        </tfoot>
      </table>
      <el-empty v-else-if="!loading && searched" description="查無資料" />
      <el-empty v-else-if="!searched" description="請設定條件後按查詢" />
    </div>
  </div>
</template>

<style scoped>
.page-sales-summary {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}
.page-sales-summary .page-title {
  margin: 0 0 6px;
  flex-shrink: 0;
}

.filter-card {
  flex-shrink: 0;
  margin-bottom: 6px;
  overflow: hidden;
}
.filter-card :deep(.el-card__body) {
  padding: 8px 10px;
  overflow: hidden;
}
.filter-row {
  margin-bottom: 6px;
}
.filter-row:last-child {
  margin-bottom: 0;
}
.range-input {
  display: flex;
  align-items: center;
  gap: 4px;
}
.range-sep {
  color: #999;
}
.w-full {
  width: 100%;
}
.filter-inline-row {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 10px;
  margin-top: 4px;
}
.inline-action {
  margin-left: auto;
  display: flex;
  gap: 6px;
  flex-wrap: nowrap;
}
.inline-label {
  font-weight: 600;
  white-space: nowrap;
}
.inline-radio :deep(.el-radio) {
  margin-right: 12px;
}
.inline-radio :deep(.el-radio:last-child) {
  margin-right: 0;
}
.inline-divider {
  width: 1px;
  height: 18px;
  background: #dcdfe6;
  margin: 0 6px;
}

.table-meta {
  margin: 4px 0;
  font-size: 15px;
  color: #666;
  flex-shrink: 0;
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

.sales-table {
  border-collapse: separate;
  border-spacing: 0;
  white-space: nowrap;
  width: max-content;
  min-width: 100%;
}
.sales-table th,
.sales-table td {
  padding: 6px 10px;
  border: 1px solid #e8e8e8;
  text-align: center;
}
.sales-table thead th {
  position: sticky;
  background: #fafafa;
  font-weight: 600;
  z-index: 2;
}
.sales-table thead tr:nth-child(1) th {
  top: 0;
}
.sales-table thead tr:nth-child(2) th {
  top: 36px;
}
.sales-table thead th.group-header {
  background: #f0f2f5;
}

.sales-table tbody tr {
  cursor: pointer;
}
.sales-table tbody tr:hover td {
  background: #f5f7fa;
}
.sales-table tbody tr.row-active td {
  background: #ecf5ff;
}
.sales-table tbody tr.row-active:hover td {
  background: #d9ecff;
}

.sales-table tfoot tr.total-row td {
  position: sticky;
  bottom: 0;
  background: #f5f5f5;
  font-weight: 700;
  border-top: 2px solid #999;
  z-index: 2;
}
.sales-table tfoot tr.total-row td.col-qty,
.sales-table tfoot tr.total-row td.col-amt {
  text-align: right;
}
.sales-table tfoot tr.total-row td.col-model {
  text-align: left;
}

.col-branch {
  min-width: 60px;
  text-align: center;
  font-weight: 600;
}
.col-model {
  min-width: 90px;
  padding-left: 10px !important;
  text-align: left;
}
.col-name {
  min-width: 110px;
  padding-left: 10px !important;
  text-align: left;
}
.col-size-group {
  min-width: 36px;
  text-align: center;
  font-weight: 600;
}
.col-qty {
  min-width: 48px;
  text-align: right;
  font-weight: 600;
}
.col-amt {
  min-width: 80px;
  text-align: right;
}
.col-size {
  min-width: 38px;
  text-align: right;
}
</style>
