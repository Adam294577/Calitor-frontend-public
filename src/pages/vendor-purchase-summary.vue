<script setup>
import axios from 'axios'
import { getVendorPurchaseSummary } from '@/api/vendorPurchaseSummary'
import { getProductBrands } from '@/api/masterData'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { today, formatDate } from '@/utils/date'
import { useExcelExport } from '@/hooks/useExcelExport'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import dayjs from 'dayjs'

const optionsStore = useOptionsStore()
const { vendorsBind } = useOptionsBindings()
const exportExcel = useExcelExport()

// === 篩選條件（預設當月 1 日 ~ 今天，避免一次撈太多） ===
const defaultFrom = () => formatDate(dayjs().startOf('month'))
const defaultTo = () => today()
const filterDateFrom = ref(defaultFrom())
const filterDateTo = ref(defaultTo())
const filterVendorIds = ref([])
const filterBrandIds = ref([])
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterBrandCodeFrom = ref('')
const filterBrandCodeTo = ref('')
const filterDealMode = ref('') // '' | '1' | '2'

const groupBy = ref('model') // model | vendor
const activeTab = ref('summary') // summary | detail

// === 下拉選項 ===
const vendors = computed(() => optionsStore.vendors)
const { displayed: displayedVendors, filterMethod: vendorFilterMethod, onVisibleChange: onVendorVisibleChange } = useCodeQueryFilter(vendors)
const brandOptions = ref([])

// === 資料 ===
const searched = ref(false)
const loading = ref(false)
const rows = ref([])
const emptyFooter = () => ({
  group_label: '合計',
  purchase_qty: 0,
  net_amount: 0,
  tax_amount: 0,
  total_amount: 0,
})
const footer = ref(emptyFooter())

// === 採購明細（依 active row 撈）===
const selectedRow = ref(null)
const detailRows = ref([])
const detailFooter = ref(emptyFooter())
const detailLoading = ref(false)

// 上次搜尋成功時的篩選 snapshot,匯出時要用這個(避免使用者改 UI 但沒重搜尋造成條件與結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    dateFrom: filterDateFrom.value,
    dateTo: filterDateTo.value,
    vendorIds: [...filterVendorIds.value],
    brandIds: [...filterBrandIds.value],
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    brandCodeFrom: filterBrandCodeFrom.value,
    brandCodeTo: filterBrandCodeTo.value,
    dealMode: filterDealMode.value,
  }
}

async function loadOptions() {
  const [, brandRes] = await Promise.allSettled([optionsStore.load(), getProductBrands({ page_size: 9999 })])
  if (brandRes.status === 'fulfilled') brandOptions.value = brandRes.value.Data || []
}

function buildBaseParams() {
  const params = {}
  params.group_by = groupBy.value
  if (filterDateFrom.value) params.date_from = filterDateFrom.value
  if (filterDateTo.value) params.date_to = filterDateTo.value
  if (filterVendorIds.value.length) params.vendor_id = filterVendorIds.value
  if (filterBrandIds.value.length) params.product_brand_id = filterBrandIds.value
  if (filterModelCodeFrom.value.trim()) params.model_code_from = filterModelCodeFrom.value.trim()
  if (filterModelCodeTo.value.trim()) params.model_code_to = filterModelCodeTo.value.trim()
  if (filterBrandCodeFrom.value.trim()) params.brand_code_from = filterBrandCodeFrom.value.trim()
  if (filterBrandCodeTo.value.trim()) params.brand_code_to = filterBrandCodeTo.value.trim()
  if (filterDealMode.value) params.deal_mode = filterDealMode.value
  return params
}

function buildSummaryParams() {
  return buildBaseParams()
}

function buildDetailParams(row) {
  const params = buildBaseParams()
  params.tab = 'detail'
  if (groupBy.value === 'vendor' && row?.vendor_id) {
    params.vendor_id = [row.vendor_id]
  } else if (groupBy.value === 'model' && row?.model_code) {
    params.model_code_from = row.model_code
    params.model_code_to = row.model_code
  }
  return params
}

async function fetchData() {
  if (loading.value) return
  searched.value = true
  loading.value = true
  rows.value = []
  selectedRow.value = null
  detailRows.value = []
  detailFooter.value = emptyFooter()
  try {
    const res = await getVendorPurchaseSummary(buildSummaryParams())
    const data = res.Data || {}
    rows.value = data.rows || []
    footer.value = data.footer || emptyFooter()
    lastFilters.value = snapshotFilters()
    if (rows.value.length) {
      selectedRow.value = rows.value[0]
      if (activeTab.value === 'detail') {
        fetchDetail()
      }
    }
  } catch (err) {
    if (axios.isCancel(err)) return
    rows.value = []
    footer.value = emptyFooter()
    ElMessage.error(err.response?.data?.Message || '載入採購統計失敗')
  } finally {
    loading.value = false
  }
}

async function fetchDetail() {
  if (!selectedRow.value) return
  if (detailLoading.value) return
  detailLoading.value = true
  detailRows.value = []
  detailFooter.value = emptyFooter()
  try {
    const res = await getVendorPurchaseSummary(buildDetailParams(selectedRow.value))
    const data = res.Data || {}
    detailRows.value = data.rows || []
    detailFooter.value = data.footer || emptyFooter()
  } catch (err) {
    if (axios.isCancel(err)) return
    detailRows.value = []
    detailFooter.value = emptyFooter()
    ElMessage.error(err.response?.data?.Message || '載入採購明細失敗')
  } finally {
    detailLoading.value = false
  }
}

function handleSelectRow(row) {
  selectedRow.value = row
  activeTab.value = 'detail'
  fetchDetail()
}

watch(activeTab, (v) => {
  if (v === 'detail' && selectedRow.value && !detailRows.value.length && !detailLoading.value) {
    fetchDetail()
  }
})

watch(groupBy, () => {
  if (searched.value) fetchData()
})

function resetSearch() {
  filterDateFrom.value = defaultFrom()
  filterDateTo.value = defaultTo()
  filterVendorIds.value = []
  filterBrandIds.value = []
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterBrandCodeFrom.value = ''
  filterBrandCodeTo.value = ''
  filterDealMode.value = ''
  searched.value = false
  rows.value = []
  footer.value = emptyFooter()
  selectedRow.value = null
  detailRows.value = []
  detailFooter.value = emptyFooter()
  activeTab.value = 'summary'
  lastFilters.value = null
}

onMounted(() => {
  loadOptions()
})

// === 數字格式（不顯示小數，金額四捨五入到整數） ===
function fmtNum(v) {
  if (v === null || v === undefined || v === '') return ''
  const n = Math.round(Number(v))
  if (!n) return ''
  return n.toLocaleString('en-US')
}
function fmtQty(v) {
  if (!v) return ''
  return Math.round(Number(v)).toLocaleString('en-US')
}

// === Excel 匯出 ===
function numOrBlank(v) {
  if (v === null || v === undefined || v === '') return ''
  const n = Math.round(Number(v))
  return n ? n : ''
}
function qtyOrBlank(v) {
  if (!v) return ''
  return Math.round(Number(v))
}

// === 匯出條件摘要用 ===
function formatYmd(s) {
  if (!s) return ''
  const m = String(s).match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!m) return s
  return `${m[1]}/${m[2]}/${m[3]}`
}
function vendorNameOf(id) {
  const v = vendors.value.find((x) => x.id === id)
  if (!v) return ''
  return v.code ? `${v.code} ${v.name}` : v.name
}
function brandNameOf(id) {
  return brandOptions.value.find((b) => b.id === id)?.name || ''
}
function dealModeLabel(v) {
  if (v === '1') return '買斷'
  if (v === '2') return '寄賣'
  return '全部'
}

async function handleExport() {
  const isDetail = activeTab.value === 'detail'
  const exportRows = isDetail ? detailRows.value : rows.value
  const f = isDetail ? detailFooter.value : footer.value
  if (!exportRows.length) {
    ElMessage.warning('沒有可匯出的資料')
    return
  }
  let headers = []
  let dataRows = []
  let footerRow = []
  let colWidths = []
  let fileSuffix = ''

  if (activeTab.value === 'summary' && groupBy.value === 'model') {
    headers = ['商品型號', '商品名稱', '總採購量', '未稅金額', '稅金', '合計金額']
    dataRows = exportRows.map((r) => [
      r.model_code,
      r.product_name,
      qtyOrBlank(r.purchase_qty),
      numOrBlank(r.net_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(r.total_amount),
    ])
    footerRow = ['合計', '', qtyOrBlank(f.purchase_qty), numOrBlank(f.net_amount), numOrBlank(f.tax_amount), numOrBlank(f.total_amount)]
    colWidths = [18, 22, 10, 12, 10, 12]
    fileSuffix = '依型號_採購總計'
  } else if (activeTab.value === 'summary' && groupBy.value === 'vendor') {
    headers = ['廠商編號', '廠商名稱', '總採購量', '未稅金額', '稅金', '合計金額']
    dataRows = exportRows.map((r) => [
      r.vendor_code,
      r.vendor_name,
      qtyOrBlank(r.purchase_qty),
      numOrBlank(r.net_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(r.total_amount),
    ])
    footerRow = ['', '合計', qtyOrBlank(f.purchase_qty), numOrBlank(f.net_amount), numOrBlank(f.tax_amount), numOrBlank(f.total_amount)]
    colWidths = [10, 22, 10, 12, 10, 12]
    fileSuffix = '依廠商_採購總計'
  } else if (activeTab.value === 'detail' && groupBy.value === 'model') {
    headers = ['廠商名稱', '採購單號', '採購日期', '採購數量', '採購單價', '採購金額', '稅金', '合計金額']
    dataRows = exportRows.map((r) => [
      r.vendor_name,
      r.purchase_no,
      r.purchase_date,
      qtyOrBlank(r.purchase_qty),
      numOrBlank(r.unit_price),
      numOrBlank(r.net_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(r.total_amount),
    ])
    footerRow = ['合計', '', '', qtyOrBlank(f.purchase_qty), '', numOrBlank(f.net_amount), numOrBlank(f.tax_amount), numOrBlank(f.total_amount)]
    colWidths = [22, 18, 12, 10, 12, 12, 10, 12]
    fileSuffix = '依型號_採購明細'
  } else {
    headers = ['商品型號', '採購單號', '採購日期', '採購數量', '採購單價', '採購金額', '稅金', '合計金額']
    dataRows = exportRows.map((r) => [
      r.model_code,
      r.purchase_no,
      r.purchase_date,
      qtyOrBlank(r.purchase_qty),
      numOrBlank(r.unit_price),
      numOrBlank(r.net_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(r.total_amount),
    ])
    footerRow = ['合計', '', '', qtyOrBlank(f.purchase_qty), '', numOrBlank(f.net_amount), numOrBlank(f.tax_amount), numOrBlank(f.total_amount)]
    colWidths = [18, 18, 12, 10, 12, 12, 10, 12]
    fileSuffix = '依廠商_採購明細'
  }

  // === 組標題 + 搜尋條件 + 表格 ===
  const colCount = headers.length
  const padTo = (row) => {
    const arr = row.slice(0, colCount)
    while (arr.length < colCount) arr.push('')
    return arr
  }
  const viewLabel = isDetail ? '採購明細' : '採購總計'
  const groupLabel = groupBy.value === 'model' ? '依型號' : '依廠商'
  const titleRow1 = '佳立特有限公司'
  const titleRow2 = `廠商採購統計(${groupLabel} - ${viewLabel})`
  const todayStr = dayjs().format('YYYYMMDD')
  const titleRow3 = `製表日期:${todayStr}`

  // 條件以 2 個為主成列;多選下拉可能很長獨佔一列
  // 讀「上次搜尋成功時」的 snapshot,避免改 UI 沒重搜就匯出造成條件 / 結果不一致
  const flt = lastFilters.value || snapshotFilters()
  const SEP = '    '
  const filterGroups = [
    [`採購日期:${formatYmd(flt.dateFrom) || '—'} ~ ${formatYmd(flt.dateTo) || '—'}`, `交易模式:${dealModeLabel(flt.dealMode)}`],
    [`商品區間:${flt.modelCodeFrom || '—'} ~ ${flt.modelCodeTo || '—'}`, `品牌區間:${flt.brandCodeFrom || '—'} ~ ${flt.brandCodeTo || '—'}`],
    [`廠商:${flt.vendorIds.length ? flt.vendorIds.map(vendorNameOf).filter(Boolean).join('、') : '全部'}`],
    [`對帳品牌:${flt.brandIds.length ? flt.brandIds.map(brandNameOf).filter(Boolean).join('、') : '全部'}`],
  ]
  // 明細頁加上選中的對象(型號/廠商),避免匯出後看不出是哪一筆
  if (isDetail && selectedRow.value) {
    const sr = selectedRow.value
    const targetLine =
      groupBy.value === 'vendor'
        ? `查詢廠商:${[sr.vendor_code, sr.vendor_name].filter(Boolean).join(' ')}`
        : `查詢型號:${[sr.model_code, sr.product_name].filter(Boolean).join(' - ')}`
    filterGroups.unshift([targetLine])
  }
  const filterLines = filterGroups.map((g) => g.join(SEP))

  const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]
  const headerRowIdx = preRows.length
  const aoa = [...preRows, headers, ...dataRows, footerRow]

  // 標題 + 條件列都跨整個寬度合併
  const merges = preRows.map((_, r) => ({ s: { r, c: 0 }, e: { r, c: colCount - 1 } }))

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
  rowStyles[headerRowIdx] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
  const dataStart = headerRowIdx + 1
  for (let i = 0; i < dataRows.length; i++) {
    rowStyles[dataStart + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: center }
  }
  rowStyles[dataStart + dataRows.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

  const freeze = { rows: headerRowIdx + 1 }
  const fileName = `廠商採購統計_${fileSuffix}_${dayjs().format('YYYYMMDD_HHmmss')}`
  await exportExcel(aoa, fileName, { sheetName: '廠商採購統計', colWidths, merges, rowStyles, freeze })
}
</script>

<template>
  <div class="page-purchase-summary">
    <h2 class="page-title">廠商採購統計</h2>

    <!-- 篩選 -->
    <el-card shadow="never" class="filter-card">
      <!-- 第 1 排:商品 / 品牌 / 日期 -->
      <el-row :gutter="10" class="filter-row">
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">商品區間</span>
            <div class="range-input">
              <el-input v-model="filterModelCodeFrom" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
              <span class="range-sep">~</span>
              <el-input v-model="filterModelCodeTo" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">品牌區間</span>
            <div class="range-input">
              <el-input v-model="filterBrandCodeFrom" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
              <span class="range-sep">~</span>
              <el-input v-model="filterBrandCodeTo" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">採購日期區間</span>
            <div class="range-input">
              <el-input v-model="filterDateFrom" placeholder="起 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
              <span class="range-sep">~</span>
              <el-input v-model="filterDateTo" placeholder="迄 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            </div>
          </div>
        </el-col>
      </el-row>
      <!-- 第 2 排:廠商 / 對帳品牌 -->
      <el-row :gutter="10" class="filter-row">
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">廠商</span>
            <el-select
              v-model="filterVendorIds"
              placeholder="全部"
              clearable
              filterable
              multiple
              collapse-tags
              collapse-tags-tooltip
              :filter-method="vendorFilterMethod"
              @visible-change="onVendorVisibleChange"
              :disabled="loading"
              v-bind="vendorsBind"
            >
              <el-option v-for="v in displayedVendors" :key="v.id" :label="`${v.code} ${v.name}`" :value="v.id" />
            </el-select>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">對帳品牌</span>
            <el-select
              v-model="filterBrandIds"
              placeholder="全部"
              clearable
              filterable
              multiple
              collapse-tags
              collapse-tags-tooltip
              :disabled="loading"
            >
              <el-option v-for="b in brandOptions" :key="b.id" :label="b.name" :value="b.id" />
            </el-select>
          </div>
        </el-col>
        <el-col :span="8" />
      </el-row>
      <div class="filter-inline-row">
        <span class="inline-label">交易模式</span>
        <el-radio-group v-model="filterDealMode" :disabled="loading" class="inline-radio">
          <el-radio value="">全部</el-radio>
          <el-radio value="1">買斷</el-radio>
          <el-radio value="2">寄賣</el-radio>
        </el-radio-group>
        <div class="inline-action">
          <el-button type="primary" :loading="loading" @click="fetchData">搜尋</el-button>
          <el-button :disabled="loading" @click="resetSearch">清除</el-button>
          <el-button type="success" :disabled="loading || !rows.length" @click="handleExport">匯出 Excel</el-button>
        </div>
      </div>
    </el-card>

    <!-- 分組 -->
    <div class="group-bar">
      <el-radio-group v-model="groupBy">
        <el-radio value="model">依型號</el-radio>
        <el-radio value="vendor">依廠商</el-radio>
      </el-radio-group>
    </div>

    <!-- Tabs -->
    <el-tabs v-model="activeTab" class="summary-tabs">
      <el-tab-pane label="採購總計" name="summary" />
      <el-tab-pane label="採購明細" name="detail" />
    </el-tabs>

    <!-- 表格：總計 -->
    <div
      v-if="searched && activeTab === 'summary'"
      v-loading="loading"
      element-loading-text="搜尋中…"
      class="table-wrap"
      :class="{ 'table-wrap--loading': loading && !rows.length }"
    >
      <!-- 依型號 - 總計 -->
      <table v-if="groupBy === 'model' && rows.length" class="cs-table clickable">
        <thead>
          <tr>
            <th class="col-label">商品型號</th>
            <th class="col-label">商品名稱</th>
            <th>總採購量</th>
            <th>未稅金額</th>
            <th>稅金</th>
            <th>合計金額</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i" :class="{ 'row-active': selectedRow === r }" @click="handleSelectRow(r)">
            <td class="col-label">{{ r.model_code }}</td>
            <td class="col-label">{{ r.product_name }}</td>
            <td class="num">{{ fmtQty(r.purchase_qty) }}</td>
            <td class="num">{{ fmtNum(r.net_amount) }}</td>
            <td class="num">{{ fmtNum(r.tax_amount) }}</td>
            <td class="num">{{ fmtNum(r.total_amount) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="footer-row">
            <td class="col-label" colspan="2">合計</td>
            <td class="num">{{ fmtQty(footer.purchase_qty) }}</td>
            <td class="num">{{ fmtNum(footer.net_amount) }}</td>
            <td class="num">{{ fmtNum(footer.tax_amount) }}</td>
            <td class="num">{{ fmtNum(footer.total_amount) }}</td>
          </tr>
        </tfoot>
      </table>

      <!-- 依廠商 - 總計 -->
      <table v-else-if="groupBy === 'vendor' && rows.length" class="cs-table clickable">
        <thead>
          <tr>
            <th>廠商編號</th>
            <th class="col-label">廠商名稱</th>
            <th>總採購量</th>
            <th>未稅金額</th>
            <th>稅金</th>
            <th>合計金額</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i" :class="{ 'row-active': selectedRow === r }" @click="handleSelectRow(r)">
            <td>{{ r.vendor_code }}</td>
            <td class="col-label">{{ r.vendor_name }}</td>
            <td class="num">{{ fmtQty(r.purchase_qty) }}</td>
            <td class="num">{{ fmtNum(r.net_amount) }}</td>
            <td class="num">{{ fmtNum(r.tax_amount) }}</td>
            <td class="num">{{ fmtNum(r.total_amount) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="footer-row">
            <td></td>
            <td class="col-label">合計</td>
            <td class="num">{{ fmtQty(footer.purchase_qty) }}</td>
            <td class="num">{{ fmtNum(footer.net_amount) }}</td>
            <td class="num">{{ fmtNum(footer.tax_amount) }}</td>
            <td class="num">{{ fmtNum(footer.total_amount) }}</td>
          </tr>
        </tfoot>
      </table>

      <el-empty v-else-if="!loading" description="無資料" />
    </div>

    <!-- 表格：明細（依 active row 撈）-->
    <div
      v-else-if="searched && activeTab === 'detail'"
      v-loading="detailLoading"
      element-loading-text="搜尋中…"
      class="table-wrap"
      :class="{ 'table-wrap--loading': detailLoading && !detailRows.length }"
    >
      <div v-if="!selectedRow" class="empty-tip">
        <el-empty description="請先在「採購總計」分頁點選一筆" />
      </div>
      <template v-else>
        <div class="detail-header">
          <span class="detail-title">
            {{
              groupBy === 'vendor'
                ? `${selectedRow.vendor_code || ''} ${selectedRow.vendor_name || ''}`
                : `${selectedRow.model_code || ''} ${selectedRow.product_name || ''}`
            }}
          </span>
        </div>

        <!-- 依型號 - 明細 -->
        <table v-if="groupBy === 'model' && detailRows.length" class="cs-table">
          <thead>
            <tr>
              <th class="col-label">廠商名稱</th>
              <th>採購單號</th>
              <th>採購日期</th>
              <th>採購數量</th>
              <th>採購單價</th>
              <th>採購金額</th>
              <th>稅金</th>
              <th>合計金額</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in detailRows" :key="i">
              <td class="col-label">{{ r.vendor_name }}</td>
              <td>{{ r.purchase_no }}</td>
              <td>{{ r.purchase_date }}</td>
              <td class="num">{{ fmtQty(r.purchase_qty) }}</td>
              <td class="num">{{ fmtNum(r.unit_price) }}</td>
              <td class="num">{{ fmtNum(r.net_amount) }}</td>
              <td class="num">{{ fmtNum(r.tax_amount) }}</td>
              <td class="num">{{ fmtNum(r.total_amount) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="footer-row">
              <td class="col-label" colspan="3">合計</td>
              <td class="num">{{ fmtQty(detailFooter.purchase_qty) }}</td>
              <td></td>
              <td class="num">{{ fmtNum(detailFooter.net_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.tax_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.total_amount) }}</td>
            </tr>
          </tfoot>
        </table>

        <!-- 依廠商 - 明細 -->
        <table v-else-if="groupBy === 'vendor' && detailRows.length" class="cs-table">
          <thead>
            <tr>
              <th class="col-label">商品型號</th>
              <th>採購單號</th>
              <th>採購日期</th>
              <th>採購數量</th>
              <th>採購單價</th>
              <th>採購金額</th>
              <th>稅金</th>
              <th>合計金額</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in detailRows" :key="i">
              <td class="col-label">{{ r.model_code }}</td>
              <td>{{ r.purchase_no }}</td>
              <td>{{ r.purchase_date }}</td>
              <td class="num">{{ fmtQty(r.purchase_qty) }}</td>
              <td class="num">{{ fmtNum(r.unit_price) }}</td>
              <td class="num">{{ fmtNum(r.net_amount) }}</td>
              <td class="num">{{ fmtNum(r.tax_amount) }}</td>
              <td class="num">{{ fmtNum(r.total_amount) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="footer-row">
              <td class="col-label" colspan="3">合計</td>
              <td class="num">{{ fmtQty(detailFooter.purchase_qty) }}</td>
              <td></td>
              <td class="num">{{ fmtNum(detailFooter.net_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.tax_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.total_amount) }}</td>
            </tr>
          </tfoot>
        </table>

        <el-empty v-else-if="!detailLoading" description="此筆在條件範圍內無明細資料" />
      </template>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.page-purchase-summary {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-width: 100%;
  overflow: hidden;
}
.page-purchase-summary :deep(.page-title) {
  margin: 0 0 6px;
  flex-shrink: 0;
}

.filter-card {
  flex-shrink: 0;
  margin-bottom: 6px;
  :deep(.el-card__body) {
    padding: 8px 10px;
  }
  .filter-row {
    margin-bottom: 6px;
    &:last-child {
      margin-bottom: 0;
    }
  }
  .filter-item {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    :deep(.el-select),
    :deep(.el-input) {
      flex: 1;
      min-width: 0;
    }
  }
  .filter-label {
    color: #606266;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .range-input {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    :deep(.el-input) {
      flex: 1;
      min-width: 0;
    }
  }
  .date-range {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .range-sep {
    color: #999;
  }
  .action-col {
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    gap: 6px;
    flex-wrap: nowrap;
  }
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
.inline-action {
  margin-left: auto;
  display: flex;
  gap: 6px;
  flex-wrap: nowrap;
}
.group-bar {
  flex-shrink: 0;
  margin-bottom: 4px;
  display: flex;
  align-items: center;
  gap: 16px;
}
.summary-tabs {
  flex-shrink: 0;
  margin-bottom: 0;
}
.summary-tabs :deep(.el-tabs__header) {
  margin: 0 0 4px;
}
.table-wrap {
  flex: 1;
  min-height: 0;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  overflow: auto;
  &--loading {
    min-height: 200px;
  }
}
.cs-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  white-space: nowrap;
  th,
  td {
    padding: 6px 8px;
    border: 1px solid #e8e8e8;
    text-align: center;
  }
  th {
    background: #fafafa;
    font-weight: 600;
    position: sticky;
    top: 0;
    z-index: 1;
    box-shadow: 0 1px 0 #e8e8e8;
  }
  .col-label {
    text-align: left;
    min-width: 120px;
  }
  .num {
    text-align: right;
  }
  .footer-row {
    background: #f5f5f5;
    font-weight: 600;
    td {
      border-top: 2px solid #ccc;
      position: sticky;
      bottom: 0;
      background: #f5f5f5;
      z-index: 1;
    }
  }
  tbody tr:hover {
    background: #f5f7fa;
  }
  &.clickable tbody tr {
    cursor: pointer;
  }
  tbody tr.row-active td {
    background: #ecf5ff;
  }
}
.detail-header {
  display: flex;
  gap: 16px;
  padding: 6px 10px;
  background: #fafafa;
  border-bottom: 1px solid #e8e8e8;
  font-weight: 600;
}
.empty-tip {
  display: flex;
  justify-content: center;
  padding: 24px 0;
}
</style>
