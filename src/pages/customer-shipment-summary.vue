<script setup>
import axios from 'axios'
import { getCustomerShipmentSummary } from '@/api/customerShipmentSummary'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { today, formatDate } from '@/utils/date'
import { useExcelExport } from '@/hooks/useExcelExport'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import dayjs from 'dayjs'

const optionsStore = useOptionsStore()
const { customersBind, adminsBind } = useOptionsBindings()
const exportExcel = useExcelExport()

// === 篩選條件（預設當月 1 日 ~ 今天，避免一次撈太多） ===
const defaultFrom = () => formatDate(dayjs().startOf('month'))
const defaultTo = () => today()
const filterDateFrom = ref(defaultFrom())
const filterDateTo = ref(defaultTo())
const filterCustomerIds = ref([])
const filterSalesmanIds = ref([])
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterBrandCodeFrom = ref('')
const filterBrandCodeTo = ref('')
const filterRemark = ref('')
const filterShipMode = ref('') // '' | '3' | '4'
const filterSupplement = ref('') // '' | '1' | '2'
const filterDealMode = ref('') // '' | '1' | '2'

const groupBy = ref('model') // model | customer
const activeTab = ref('summary') // summary | detail

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)
const admins = computed(() => optionsStore.admins)
// 客戶下拉:code 前綴優先,輸入 01 時 01 排在 0D001/0S001 前
const { displayed: displayedCustomers, filterMethod: customerFilterMethod, onVisibleChange: onCustomerVisibleChange } = useCodeQueryFilter(customers)

// === 資料 ===
const searched = ref(false)
const loading = ref(false)
const rows = ref([]) // 出貨總計 列
const emptyFooter = () => ({
  group_label: '合計',
  ship_qty: 0,
  ship_amount: 0,
  return_qty: 0,
  return_amount: 0,
  net_qty: 0,
  net_amount: 0,
  tax_amount: 0,
  total_amount: 0,
  cost: 0,
  gross: 0,
  gross_rate: 0,
})
const footer = ref(emptyFooter())

// === 出貨明細（依 active row 撈）===
const selectedRow = ref(null)
const detailRows = ref([])
const detailFooter = ref(emptyFooter())
const detailLoading = ref(false)

// 上次搜尋成功時的篩選 snapshot,匯出時用這個(避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    dateFrom: filterDateFrom.value,
    dateTo: filterDateTo.value,
    customerIds: [...filterCustomerIds.value],
    salesmanIds: [...filterSalesmanIds.value],
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    brandCodeFrom: filterBrandCodeFrom.value,
    brandCodeTo: filterBrandCodeTo.value,
    remark: filterRemark.value,
    shipMode: filterShipMode.value,
    supplement: filterSupplement.value,
    dealMode: filterDealMode.value,
  }
}

async function loadOptions() {
  await optionsStore.load()
}

function buildBaseParams() {
  const params = {}
  params.group_by = groupBy.value
  if (filterDateFrom.value) params.date_from = filterDateFrom.value
  if (filterDateTo.value) params.date_to = filterDateTo.value
  if (filterCustomerIds.value.length) params.customer_id = filterCustomerIds.value
  if (filterSalesmanIds.value.length) params.salesman_id = filterSalesmanIds.value
  if (filterModelCodeFrom.value.trim()) params.model_code_from = filterModelCodeFrom.value.trim()
  if (filterModelCodeTo.value.trim()) params.model_code_to = filterModelCodeTo.value.trim()
  if (filterBrandCodeFrom.value.trim()) params.brand_code_from = filterBrandCodeFrom.value.trim()
  if (filterBrandCodeTo.value.trim()) params.brand_code_to = filterBrandCodeTo.value.trim()
  if (filterShipMode.value) params.ship_mode = filterShipMode.value
  if (filterSupplement.value) params.supplement = filterSupplement.value
  if (filterDealMode.value) params.deal_mode = filterDealMode.value
  if (groupBy.value === 'customer' && filterRemark.value.trim()) params.remark = filterRemark.value.trim()
  return params
}

function buildSummaryParams() {
  return buildBaseParams()
}

function buildDetailParams(row) {
  const params = buildBaseParams()
  params.tab = 'detail'
  if (groupBy.value === 'customer' && row?.customer_id) {
    params.customer_id = [row.customer_id]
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
    const res = await getCustomerShipmentSummary(buildSummaryParams())
    const data = res.Data || {}
    rows.value = data.rows || []
    footer.value = data.footer || emptyFooter()
    lastFilters.value = snapshotFilters()
    if (rows.value.length) {
      selectedRow.value = rows.value[0]
      // 若搜尋當下使用者已在明細 tab,順便撈第一筆明細
      if (activeTab.value === 'detail') {
        fetchDetail()
      }
    }
  } catch (err) {
    if (axios.isCancel(err)) return
    rows.value = []
    footer.value = emptyFooter()
    ElMessage.error(err.response?.data?.Message || '載入出貨統計失敗')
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
    const res = await getCustomerShipmentSummary(buildDetailParams(selectedRow.value))
    const data = res.Data || {}
    detailRows.value = data.rows || []
    detailFooter.value = data.footer || emptyFooter()
  } catch (err) {
    if (axios.isCancel(err)) return
    detailRows.value = []
    detailFooter.value = emptyFooter()
    ElMessage.error(err.response?.data?.Message || '載入出貨明細失敗')
  } finally {
    detailLoading.value = false
  }
}

function handleSelectRow(row) {
  selectedRow.value = row
  activeTab.value = 'detail'
  fetchDetail()
}

// 切到明細 tab：若 active row 已有但還沒撈過明細,自動撈
watch(activeTab, (v) => {
  if (v === 'detail' && selectedRow.value && !detailRows.value.length && !detailLoading.value) {
    fetchDetail()
  }
})

// groupBy 切換：重撈總計、清掉 active row 與明細
watch(groupBy, () => {
  if (searched.value) fetchData()
})

function resetSearch() {
  filterDateFrom.value = defaultFrom()
  filterDateTo.value = defaultTo()
  filterCustomerIds.value = []
  filterSalesmanIds.value = []
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterBrandCodeFrom.value = ''
  filterBrandCodeTo.value = ''
  filterRemark.value = ''
  filterShipMode.value = ''
  filterSupplement.value = ''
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
function fmtRate(v) {
  if (v === null || v === undefined || v === '') return ''
  return String(Math.round(Number(v)))
}

// === Excel 匯出：依目前 tab / groupBy 輸出對應表格 ===
function numOrBlank(v) {
  if (v === null || v === undefined || v === '') return ''
  const n = Math.round(Number(v))
  return n ? n : ''
}
function qtyOrBlank(v) {
  if (!v) return ''
  return Math.round(Number(v))
}
function rateOrBlank(v) {
  if (v === null || v === undefined || v === '') return ''
  return Math.round(Number(v))
}

// === 匯出條件摘要用 ===
function formatYmd(s) {
  if (!s) return ''
  const m = String(s).match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!m) return s
  return `${m[1]}/${m[2]}/${m[3]}`
}
function customerNameOf(id) {
  const c = customers.value.find((x) => x.id === id)
  if (!c) return ''
  return c.code ? `${c.code} ${c.short_name || c.name}` : c.short_name || c.name
}
function salesmanNameOf(id) {
  const a = admins.value.find((x) => x.id === id)
  if (!a) return ''
  return a.name || a.username || ''
}
function shipModeLabel(v) {
  if (v === '3') return '出貨'
  if (v === '4') return '退貨'
  return '全部'
}
function supplementLabel(v) {
  if (v === '1') return '舖貨'
  if (v === '2') return '補號'
  return '全部'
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
    headers = ['商品型號', '出貨量', '出貨金額', '退貨量', '退貨金額', '總出貨量', '未稅金額', '稅金', '合計金額', '成本', '毛利', '毛利率%']
    dataRows = exportRows.map((r) => [
      r.model_code,
      qtyOrBlank(r.ship_qty),
      numOrBlank(r.ship_amount),
      qtyOrBlank(r.return_qty),
      numOrBlank(r.return_amount),
      qtyOrBlank(r.net_qty),
      numOrBlank(r.net_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(r.total_amount),
      numOrBlank(r.cost),
      numOrBlank(r.gross),
      rateOrBlank(r.gross_rate),
    ])
    footerRow = [
      '合計',
      qtyOrBlank(f.ship_qty),
      numOrBlank(f.ship_amount),
      qtyOrBlank(f.return_qty),
      numOrBlank(f.return_amount),
      qtyOrBlank(f.net_qty),
      numOrBlank(f.net_amount),
      numOrBlank(f.tax_amount),
      numOrBlank(f.total_amount),
      numOrBlank(f.cost),
      numOrBlank(f.gross),
      rateOrBlank(f.gross_rate),
    ]
    colWidths = [18, 10, 12, 10, 12, 10, 12, 10, 12, 12, 12, 10]
    fileSuffix = '依型號_出貨總計'
  } else if (activeTab.value === 'summary' && groupBy.value === 'customer') {
    headers = [
      '客戶編號',
      '客戶名稱',
      '出貨數量',
      '出貨金額',
      '退貨數量',
      '退貨金額',
      '總出貨量',
      '未稅金額',
      '稅金',
      '合計金額',
      '成本',
      '毛利',
      '毛利%',
    ]
    dataRows = exportRows.map((r) => [
      r.customer_code,
      r.customer_name,
      qtyOrBlank(r.ship_qty),
      numOrBlank(r.ship_amount),
      qtyOrBlank(r.return_qty),
      numOrBlank(r.return_amount),
      qtyOrBlank(r.net_qty),
      numOrBlank(r.net_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(r.total_amount),
      numOrBlank(r.cost),
      numOrBlank(r.gross),
      rateOrBlank(r.gross_rate),
    ])
    footerRow = [
      '',
      '合計',
      qtyOrBlank(f.ship_qty),
      numOrBlank(f.ship_amount),
      qtyOrBlank(f.return_qty),
      numOrBlank(f.return_amount),
      qtyOrBlank(f.net_qty),
      numOrBlank(f.net_amount),
      numOrBlank(f.tax_amount),
      numOrBlank(f.total_amount),
      numOrBlank(f.cost),
      numOrBlank(f.gross),
      rateOrBlank(f.gross_rate),
    ]
    colWidths = [10, 22, 10, 12, 10, 12, 10, 12, 10, 12, 12, 12, 10]
    fileSuffix = '依客戶_出貨總計'
  } else if (activeTab.value === 'detail' && groupBy.value === 'model') {
    headers = ['客戶名稱', '出貨單號', '出貨日期', '出貨數量', '出貨批價', '折數', '出貨金額', '稅金', '合計金額', '成本', '毛利', '異動']
    dataRows = exportRows.map((r) => [
      r.customer_name,
      r.shipment_no,
      r.shipment_date,
      qtyOrBlank(r.ship_qty || r.return_qty),
      numOrBlank(r.unit_price),
      rateOrBlank(r.discount),
      numOrBlank(r.ship_amount || r.return_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(Math.abs(Number(r.total_amount) || 0)),
      numOrBlank(r.cost),
      numOrBlank(r.gross),
      r.shipment_mode === 4 ? '退' : '',
    ])
    footerRow = [
      '合計',
      '',
      '',
      qtyOrBlank(f.net_qty),
      '',
      '',
      numOrBlank(f.net_amount),
      numOrBlank(f.tax_amount),
      numOrBlank(f.total_amount),
      numOrBlank(f.cost),
      numOrBlank(f.gross),
      '',
    ]
    colWidths = [22, 18, 12, 10, 12, 8, 12, 10, 12, 12, 12, 6]
    fileSuffix = '依型號_出貨明細'
  } else {
    headers = ['商品型號', '出貨單號', '出貨日期', '出貨數量', '出貨批價', '折數', '出貨金額', '稅金', '合計金額', '成本', '毛利', '標記']
    dataRows = exportRows.map((r) => [
      r.model_code,
      r.shipment_no,
      r.shipment_date,
      qtyOrBlank(r.ship_qty || r.return_qty),
      numOrBlank(r.unit_price),
      rateOrBlank(r.discount),
      numOrBlank(r.ship_amount || r.return_amount),
      numOrBlank(r.tax_amount),
      numOrBlank(Math.abs(Number(r.total_amount) || 0)),
      numOrBlank(r.cost),
      numOrBlank(r.gross),
      r.shipment_mode === 4 ? '退' : '',
    ])
    footerRow = [
      '合計',
      '',
      '',
      qtyOrBlank(f.net_qty),
      '',
      '',
      numOrBlank(f.net_amount),
      numOrBlank(f.tax_amount),
      numOrBlank(f.total_amount),
      numOrBlank(f.cost),
      numOrBlank(f.gross),
      '',
    ]
    colWidths = [18, 18, 12, 10, 12, 8, 12, 10, 12, 12, 12, 8]
    fileSuffix = '依客戶_出貨明細'
  }

  // === 組標題 + 搜尋條件 + 表格 ===
  const colCount = headers.length
  const padTo = (row) => {
    const arr = row.slice(0, colCount)
    while (arr.length < colCount) arr.push('')
    return arr
  }
  const viewLabel = isDetail ? '出貨明細' : '出貨總計'
  const groupLabel = groupBy.value === 'model' ? '依型號' : '依客戶'
  const titleRow1 = '佳立特有限公司'
  const titleRow2 = `客戶出貨統計(${groupLabel} - ${viewLabel})`
  const todayStr = dayjs().format('YYYYMMDD')
  const titleRow3 = `製表日期:${todayStr}`

  // 讀「上次搜尋成功時」的 snapshot,避免改 UI 沒重搜就匯出造成條件 / 結果不一致
  const flt = lastFilters.value || snapshotFilters()
  const SEP = '    '
  const filterGroups = [
    [`出貨日期:${formatYmd(flt.dateFrom) || '—'} ~ ${formatYmd(flt.dateTo) || '—'}`, `出貨方式:${shipModeLabel(flt.shipMode)}`],
    [`商品區間:${flt.modelCodeFrom || '—'} ~ ${flt.modelCodeTo || '—'}`, `品牌區間:${flt.brandCodeFrom || '—'} ~ ${flt.brandCodeTo || '—'}`],
    [`補貨方式:${supplementLabel(flt.supplement)}`, `交易模式:${dealModeLabel(flt.dealMode)}`],
    [`客戶:${flt.customerIds.length ? flt.customerIds.map(customerNameOf).filter(Boolean).join('、') : '全部'}`],
    [`業務員:${flt.salesmanIds.length ? flt.salesmanIds.map(salesmanNameOf).filter(Boolean).join('、') : '全部'}`],
  ]
  if (groupBy.value === 'customer' && (flt.remark || '').trim()) {
    filterGroups.push([`備註:${flt.remark.trim()}`])
  }
  if (isDetail && selectedRow.value) {
    const sr = selectedRow.value
    const targetLine =
      groupBy.value === 'customer'
        ? `查詢客戶:${[sr.customer_code, sr.customer_name].filter(Boolean).join(' ')}`
        : `查詢型號:${[sr.model_code, sr.product_name].filter(Boolean).join(' - ')}`
    filterGroups.unshift([targetLine])
  }
  const filterLines = filterGroups.map((g) => g.join(SEP))

  const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]
  const headerRowIdx = preRows.length
  const aoa = [...preRows, headers, ...dataRows, footerRow]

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
  const fileName = `客戶出貨統計_${fileSuffix}_${dayjs().format('YYYYMMDD_HHmmss')}`
  await exportExcel(aoa, fileName, { sheetName: '客戶出貨統計', colWidths, merges, rowStyles, freeze })
}
</script>

<template>
  <div class="page-shipment-summary">
    <h2 class="page-title">客戶出貨統計</h2>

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
            <span class="filter-label">出貨日期區間</span>
            <div class="range-input">
              <el-input v-model="filterDateFrom" placeholder="起 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
              <span class="range-sep">~</span>
              <el-input v-model="filterDateTo" placeholder="迄 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            </div>
          </div>
        </el-col>
      </el-row>
      <!-- 第 2 排:客戶 / 員工 -->
      <el-row :gutter="10" class="filter-row">
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">客戶</span>
            <el-select
              v-model="filterCustomerIds"
              placeholder="全部"
              clearable
              filterable
              multiple
              collapse-tags
              collapse-tags-tooltip
              :filter-method="customerFilterMethod"
              @visible-change="onCustomerVisibleChange"
              :disabled="loading"
              v-bind="customersBind"
            >
              <el-option v-for="c in displayedCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
            </el-select>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">員工 (業務)</span>
            <el-select
              v-model="filterSalesmanIds"
              placeholder="全部"
              clearable
              filterable
              multiple
              collapse-tags
              collapse-tags-tooltip
              :disabled="loading"
              v-bind="adminsBind"
            >
              <el-option v-for="a in admins" :key="a.id" :label="a.name" :value="a.id" />
            </el-select>
          </div>
        </el-col>
        <el-col :span="8" />
      </el-row>
      <div class="filter-inline-row">
        <span class="inline-label">出貨方式</span>
        <el-radio-group v-model="filterShipMode" :disabled="loading" class="inline-radio">
          <el-radio value="">全部</el-radio>
          <el-radio value="3">出貨</el-radio>
          <el-radio value="4">退貨</el-radio>
        </el-radio-group>
        <span class="inline-divider"></span>
        <span class="inline-label">補貨方式</span>
        <el-radio-group v-model="filterSupplement" :disabled="loading" class="inline-radio">
          <el-radio value="">全部</el-radio>
          <el-radio value="1">舖貨</el-radio>
          <el-radio value="2">補號</el-radio>
        </el-radio-group>
        <span class="inline-divider"></span>
        <span class="inline-label">交易模式</span>
        <el-radio-group v-model="filterDealMode" :disabled="loading" class="inline-radio">
          <el-radio value="">全部</el-radio>
          <el-radio value="1">買斷</el-radio>
          <el-radio value="2">寄賣</el-radio>
        </el-radio-group>
      </div>
      <div class="filter-inline-row action-row">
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
        <el-radio value="customer">依客戶</el-radio>
      </el-radio-group>
    </div>

    <!-- Tabs -->
    <el-tabs v-model="activeTab" class="summary-tabs">
      <el-tab-pane label="出貨總計" name="summary" />
      <el-tab-pane label="出貨明細" name="detail" />
    </el-tabs>

    <!-- 表格 -->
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
            <th>出貨量</th>
            <th>出貨金額</th>
            <th>退貨量</th>
            <th>退貨金額</th>
            <th>總出貨量</th>
            <th>未稅金額</th>
            <th>稅金</th>
            <th>合計金額</th>
            <th>成本</th>
            <th>毛利</th>
            <th>毛利率%</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i" :class="{ 'row-active': selectedRow === r }" @click="handleSelectRow(r)">
            <td class="col-label">{{ r.model_code }}</td>
            <td class="num">{{ fmtQty(r.ship_qty) }}</td>
            <td class="num">{{ fmtNum(r.ship_amount) }}</td>
            <td class="num">{{ fmtQty(r.return_qty) }}</td>
            <td class="num">{{ fmtNum(r.return_amount) }}</td>
            <td class="num">{{ fmtQty(r.net_qty) }}</td>
            <td class="num">{{ fmtNum(r.net_amount) }}</td>
            <td class="num">{{ fmtNum(r.tax_amount) }}</td>
            <td class="num">{{ fmtNum(r.total_amount) }}</td>
            <td class="num">{{ fmtNum(r.cost) }}</td>
            <td class="num">{{ fmtNum(r.gross) }}</td>
            <td class="num">{{ fmtRate(r.gross_rate) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="footer-row">
            <td class="col-label">合計</td>
            <td class="num">{{ fmtQty(footer.ship_qty) }}</td>
            <td class="num">{{ fmtNum(footer.ship_amount) }}</td>
            <td class="num">{{ fmtQty(footer.return_qty) }}</td>
            <td class="num">{{ fmtNum(footer.return_amount) }}</td>
            <td class="num">{{ fmtQty(footer.net_qty) }}</td>
            <td class="num">{{ fmtNum(footer.net_amount) }}</td>
            <td class="num">{{ fmtNum(footer.tax_amount) }}</td>
            <td class="num">{{ fmtNum(footer.total_amount) }}</td>
            <td class="num">{{ fmtNum(footer.cost) }}</td>
            <td class="num">{{ fmtNum(footer.gross) }}</td>
            <td class="num">{{ fmtRate(footer.gross_rate) }}</td>
          </tr>
        </tfoot>
      </table>

      <!-- 依客戶 - 總計 -->
      <table v-else-if="groupBy === 'customer' && rows.length" class="cs-table clickable">
        <thead>
          <tr>
            <th>客戶編號</th>
            <th class="col-label">客戶名稱</th>
            <th>出貨數量</th>
            <th>出貨金額</th>
            <th>退貨數量</th>
            <th>退貨金額</th>
            <th>總出貨量</th>
            <th>未稅金額</th>
            <th>稅金</th>
            <th>合計金額</th>
            <th>成本</th>
            <th>毛利</th>
            <th>毛利%</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i" :class="{ 'row-active': selectedRow === r }" @click="handleSelectRow(r)">
            <td>{{ r.customer_code }}</td>
            <td class="col-label">{{ r.customer_name }}</td>
            <td class="num">{{ fmtQty(r.ship_qty) }}</td>
            <td class="num">{{ fmtNum(r.ship_amount) }}</td>
            <td class="num">{{ fmtQty(r.return_qty) }}</td>
            <td class="num">{{ fmtNum(r.return_amount) }}</td>
            <td class="num">{{ fmtQty(r.net_qty) }}</td>
            <td class="num">{{ fmtNum(r.net_amount) }}</td>
            <td class="num">{{ fmtNum(r.tax_amount) }}</td>
            <td class="num">{{ fmtNum(r.total_amount) }}</td>
            <td class="num">{{ fmtNum(r.cost) }}</td>
            <td class="num">{{ fmtNum(r.gross) }}</td>
            <td class="num">{{ fmtRate(r.gross_rate) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="footer-row">
            <td></td>
            <td class="col-label">合計</td>
            <td class="num">{{ fmtQty(footer.ship_qty) }}</td>
            <td class="num">{{ fmtNum(footer.ship_amount) }}</td>
            <td class="num">{{ fmtQty(footer.return_qty) }}</td>
            <td class="num">{{ fmtNum(footer.return_amount) }}</td>
            <td class="num">{{ fmtQty(footer.net_qty) }}</td>
            <td class="num">{{ fmtNum(footer.net_amount) }}</td>
            <td class="num">{{ fmtNum(footer.tax_amount) }}</td>
            <td class="num">{{ fmtNum(footer.total_amount) }}</td>
            <td class="num">{{ fmtNum(footer.cost) }}</td>
            <td class="num">{{ fmtNum(footer.gross) }}</td>
            <td class="num">{{ fmtRate(footer.gross_rate) }}</td>
          </tr>
        </tfoot>
      </table>

      <el-empty v-else-if="!loading" description="無資料" />
    </div>

    <!-- 出貨明細：依 active row 撈 -->
    <div
      v-else-if="searched && activeTab === 'detail'"
      v-loading="detailLoading"
      element-loading-text="搜尋中…"
      class="table-wrap"
      :class="{ 'table-wrap--loading': detailLoading && !detailRows.length }"
    >
      <div v-if="!selectedRow" class="empty-tip">
        <el-empty description="請先在「出貨總計」分頁點選一筆" />
      </div>
      <template v-else>
        <div class="detail-header">
          <span class="detail-title">
            {{ groupBy === 'customer' ? `${selectedRow.customer_code || ''} ${selectedRow.customer_name || ''}` : selectedRow.model_code }}
          </span>
        </div>

        <!-- 依型號 - 明細 -->
        <table v-if="groupBy === 'model' && detailRows.length" class="cs-table">
          <thead>
            <tr>
              <th class="col-label">客戶名稱</th>
              <th>出貨單號</th>
              <th>出貨日期</th>
              <th>出貨數量</th>
              <th>出貨批價</th>
              <th>折數</th>
              <th>出貨金額</th>
              <th>稅金</th>
              <th>合計金額</th>
              <th>成本</th>
              <th>毛利</th>
              <th>異動</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in detailRows" :key="i" :class="{ 'row-return': r.shipment_mode === 4 }">
              <td class="col-label">{{ r.customer_name }}</td>
              <td>{{ r.shipment_no }}</td>
              <td>{{ r.shipment_date }}</td>
              <td class="num">{{ fmtQty(r.ship_qty || r.return_qty) }}</td>
              <td class="num">{{ fmtNum(r.unit_price) }}</td>
              <td class="num">{{ fmtRate(r.discount) }}</td>
              <td class="num">{{ fmtNum(r.ship_amount || r.return_amount) }}</td>
              <td class="num">{{ fmtNum(r.tax_amount) }}</td>
              <td class="num">{{ fmtNum(Math.abs(r.total_amount)) }}</td>
              <td class="num">{{ fmtNum(r.cost) }}</td>
              <td class="num">{{ fmtNum(r.gross) }}</td>
              <td>{{ r.shipment_mode === 4 ? '退' : '' }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="footer-row">
              <td class="col-label" colspan="3">合計</td>
              <td class="num">{{ fmtQty(detailFooter.net_qty) }}</td>
              <td></td>
              <td></td>
              <td class="num">{{ fmtNum(detailFooter.net_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.tax_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.total_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.cost) }}</td>
              <td class="num">{{ fmtNum(detailFooter.gross) }}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>

        <!-- 依客戶 - 明細 -->
        <table v-else-if="groupBy === 'customer' && detailRows.length" class="cs-table">
          <thead>
            <tr>
              <th class="col-label">商品型號</th>
              <th>出貨單號</th>
              <th>出貨日期</th>
              <th>出貨數量</th>
              <th>出貨批價</th>
              <th>折數</th>
              <th>出貨金額</th>
              <th>稅金</th>
              <th>合計金額</th>
              <th>成本</th>
              <th>毛利</th>
              <th>標記</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in detailRows" :key="i" :class="{ 'row-return': r.shipment_mode === 4 }">
              <td class="col-label">{{ r.model_code }}</td>
              <td>{{ r.shipment_no }}</td>
              <td>{{ r.shipment_date }}</td>
              <td class="num">{{ fmtQty(r.ship_qty || r.return_qty) }}</td>
              <td class="num">{{ fmtNum(r.unit_price) }}</td>
              <td class="num">{{ fmtRate(r.discount) }}</td>
              <td class="num">{{ fmtNum(r.ship_amount || r.return_amount) }}</td>
              <td class="num">{{ fmtNum(r.tax_amount) }}</td>
              <td class="num">{{ fmtNum(Math.abs(r.total_amount)) }}</td>
              <td class="num">{{ fmtNum(r.cost) }}</td>
              <td class="num">{{ fmtNum(r.gross) }}</td>
              <td>{{ r.shipment_mode === 4 ? '退' : '' }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="footer-row">
              <td class="col-label" colspan="3">合計</td>
              <td class="num">{{ fmtQty(detailFooter.net_qty) }}</td>
              <td></td>
              <td></td>
              <td class="num">{{ fmtNum(detailFooter.net_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.tax_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.total_amount) }}</td>
              <td class="num">{{ fmtNum(detailFooter.cost) }}</td>
              <td class="num">{{ fmtNum(detailFooter.gross) }}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>

        <el-empty v-else-if="!detailLoading" description="此筆在條件範圍內無明細資料" />
      </template>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.page-shipment-summary {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-width: 100%;
  overflow: hidden;
}
.page-shipment-summary :deep(.page-title) {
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
  .row-return td {
    color: #c45656;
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
