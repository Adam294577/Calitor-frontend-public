<script setup>
import { getPurchaseRecords } from '@/api/purchaseRecordQuery'
import { getBrands } from '@/api/masterData'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { useExcelExport } from '@/hooks/useExcelExport'
import dayjs from 'dayjs'

const optionsStore = useOptionsStore()
const exportExcel = useExcelExport()

const STOCK_MODE_OPTIONS = [
  { value: '', label: '全部' },
  { value: '1', label: '進貨' },
  { value: '2', label: '退貨' },
]

const MIN_SIZE_COLS = 16

const nowYmdHm = () => dayjs().format('YYYYMMDDHHmm')

// === 篩選 ===
const filterCreatedFrom = ref('')
const filterCreatedTo = ref(nowYmdHm())
const filterCustomerIds = ref([])
const filterBrandIds = ref([])
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterStockMode = ref('')

// === 下拉資料 ===
const customers = computed(() => optionsStore.customers)
const branchCustomers = computed(() => customers.value.filter((c) => c.branch_code))
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchCustomers)
const brandOptions = ref([])

async function loadOptions() {
  const [, brandRes] = await Promise.allSettled([optionsStore.load(), getBrands({ page_size: 9999 })])
  if (brandRes.status === 'fulfilled') brandOptions.value = brandRes.value.Data || []
}

// === 列表狀態 ===
const rows = ref([]) // 每列 = 一筆 stock_item
const total = ref(0) // 跨全部符合條件的筆數(分頁用)
const footer = ref({ total_qty: 0 }) // 跨全部符合條件的合計
const page = ref(1)
const pageSize = ref(100)
const loading = ref(false)
const searched = ref(false)
const activeTab = ref('summary') // summary | detail
const tableWrapRef = ref(null)

// 用 stock_item_id 跨 tab 對位,而非 index
const selectedStockItemId = ref(null)
const selectedRowIdx = computed(() => {
  if (selectedStockItemId.value == null) return null
  const idx = rows.value.findIndex((r) => r.stock_item_id === selectedStockItemId.value)
  return idx >= 0 ? idx : null
})

// 上次搜尋成功時的篩選 snapshot,匯出時的「重抓全量」與「條件區」都讀這個
// (避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    createdFrom: filterCreatedFrom.value,
    createdTo: filterCreatedTo.value,
    customerIds: [...filterCustomerIds.value],
    brandIds: [...filterBrandIds.value],
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    stockMode: filterStockMode.value,
  }
}

function buildBaseParams(src) {
  const f = src || {
    createdFrom: filterCreatedFrom.value,
    createdTo: filterCreatedTo.value,
    customerIds: filterCustomerIds.value,
    brandIds: filterBrandIds.value,
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    stockMode: filterStockMode.value,
  }
  const p = {}
  if (f.createdFrom) p.created_from = f.createdFrom
  if (f.createdTo) p.created_to = f.createdTo
  // 多選欄位用逗號字串送(避免 axios 加 [] 後綴讓後端 QueryArray 拿不到)
  if (f.customerIds?.length) p.customer_id = f.customerIds.join(',')
  if (f.brandIds?.length) p.brand_id = f.brandIds.join(',')
  if (f.modelCodeFrom?.trim()) p.model_code_from = f.modelCodeFrom.trim()
  if (f.modelCodeTo?.trim()) p.model_code_to = f.modelCodeTo.trim()
  if (f.stockMode) p.stock_mode = f.stockMode
  return p
}

async function fetchData() {
  if (loading.value) return
  loading.value = true
  searched.value = true
  // 在 await 前清空舊資料,讓搜尋中是「空表 + spinner」而非「舊資料半透明遮罩」
  rows.value = []
  total.value = 0
  footer.value = { total_qty: 0 }
  selectedStockItemId.value = null
  try {
    const snapshot = snapshotFilters()
    const params = { ...buildBaseParams(snapshot), page: page.value, page_size: pageSize.value }
    const res = await getPurchaseRecords(params)
    const data = res.Data || {}
    rows.value = data.rows || []
    footer.value = data.footer || { total_qty: 0 }
    total.value = res.Total || 0
    lastFilters.value = snapshot
    if (rows.value.length) selectedStockItemId.value = rows.value[0].stock_item_id
  } catch (err) {
    rows.value = []
    total.value = 0
    footer.value = { total_qty: 0 }
    ElMessage.error(err.response?.data?.Message || '查詢失敗')
  } finally {
    loading.value = false
  }
}

function doSearch() {
  page.value = 1
  fetchData()
}

function resetSearch() {
  filterCreatedFrom.value = ''
  filterCreatedTo.value = nowYmdHm()
  filterCustomerIds.value = []
  filterBrandIds.value = []
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterStockMode.value = ''
  page.value = 1
  rows.value = []
  total.value = 0
  selectedStockItemId.value = null
  searched.value = false
  lastFilters.value = null
}

function handlePageChange(p) {
  page.value = p
  fetchData()
}
function handleSizeChange(s) {
  pageSize.value = s
  page.value = 1
  fetchData()
}

function selectRow(row) {
  if (selectedStockItemId.value === row.stock_item_id) {
    // 已選中時再點 → 切換 tab(總計 ↔ 明細)
    activeTab.value = activeTab.value === 'summary' ? 'detail' : 'summary'
    return
  }
  selectedStockItemId.value = row.stock_item_id
}

// 切 tab 後把選中列捲回可視範圍中央
watch(activeTab, async () => {
  await nextTick()
  scrollSelectedIntoView()
})

function scrollSelectedIntoView() {
  const wrap = tableWrapRef.value
  if (!wrap) return
  const idx = selectedRowIdx.value
  if (idx == null || idx < 0) {
    wrap.scrollTop = 0
    return
  }
  const trs = wrap.querySelectorAll('tbody tr')
  const tr = trs[idx]
  if (!tr) return
  const wrapRect = wrap.getBoundingClientRect()
  const trRect = tr.getBoundingClientRect()
  const trTopInWrap = trRect.top - wrapRect.top + wrap.scrollTop
  wrap.scrollTop = trTopInWrap - wrap.clientHeight / 2 + trRect.height / 2
}

// === 明細 tab — Active 列決定 size header label ===
const activeSizeOptions = computed(() => {
  const idx = selectedRowIdx.value
  if (idx == null || !rows.value[idx]) return []
  return rows.value[idx].size_options || []
})
const sizeColCount = computed(() => Math.max(MIN_SIZE_COLS, activeSizeOptions.value.length))

function getSizeQty(row, colIdx) {
  const rowOpt = (row.size_options || [])[colIdx]
  if (!rowOpt) return ''
  return row.sizes?.[String(rowOpt.id)] || ''
}

// === 格式化 ===
function formatVendor(row) {
  const code = (row?.vendor_code || '').trim()
  const name = (row?.vendor_name || '').trim()
  if (code && name) return `${code} - ${name}`
  return code || name || ''
}
function formatCreatedAt(ts) {
  if (!ts) return ''
  return dayjs(ts).format('YYYY/MM/DD HH:mm')
}
function formatYmdHm(s) {
  if (!s) return ''
  const m = String(s).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/)
  if (!m) return s
  return `${m[1]}/${m[2]}/${m[3]} ${m[4]}:${m[5]}`
}
function stockModeLabel(v) {
  return STOCK_MODE_OPTIONS.find((o) => o.value === String(v ?? ''))?.label || '全部'
}
function customerNameOf(id) {
  const c = branchCustomers.value.find((x) => x.id === id)
  if (!c) return ''
  return c.code ? `${c.code} ${c.short_name || c.name}` : c.short_name || c.name
}
function brandNameOf(id) {
  const b = brandOptions.value.find((x) => x.id === id)
  if (!b) return ''
  return b.code ? `${b.code} - ${b.name}` : b.name
}

// === 拉全量(列印/匯出共用,最多 5000) ===
// 用上次搜尋成功的 snapshot 重抓,而非當前 UI 篩選,避免改 UI 沒重搜的不一致
async function fetchAllForExport() {
  const params = { ...buildBaseParams(lastFilters.value), page: 1, page_size: 5000 }
  const res = await getPurchaseRecords(params)
  const data = res.Data || {}
  return {
    rows: data.rows || [],
    footer: data.footer || { total_qty: 0 },
  }
}

// === Excel ===
async function handleExport() {
  loading.value = true
  try {
    const { rows: allRows, footer: allFooter } = await fetchAllForExport()
    if (!allRows.length) {
      ElMessage.warning('無資料可匯出')
      return
    }
    const isDetail = activeTab.value === 'detail'
    let headers, data, colWidths, footerRow
    if (isDetail) {
      const maxOptCount = Math.max(MIN_SIZE_COLS, ...allRows.map((r) => (r.size_options || []).length))
      const baseRow = allRows.reduce((a, b) => ((b.size_options || []).length > (a.size_options || []).length ? b : a), allRows[0])
      const baseOpts = baseRow.size_options || []
      headers = ['商品型號', '進貨單號', '進貨廠商', '進貨日期', '數量']
      for (let i = 0; i < maxOptCount; i++) headers.push(baseOpts[i]?.label || '')
      data = allRows.map((r) => {
        const base = [r.model_code, r.stock_no, formatVendor(r), formatCreatedAt(r.created_at), r.total_qty]
        for (let i = 0; i < maxOptCount; i++) base.push(getSizeQty(r, i) || '')
        return base
      })
      footerRow = ['合計', '', '', '', allFooter.total_qty || 0, ...new Array(maxOptCount).fill('')]
      colWidths = [16, 18, 24, 20, 8, ...new Array(maxOptCount).fill(6)]
    } else {
      headers = ['商品型號', '進貨單號', '進貨廠商', '進貨日期', '數量']
      data = allRows.map((r) => [r.model_code, r.stock_no, formatVendor(r), formatCreatedAt(r.created_at), r.total_qty])
      footerRow = ['合計', '', '', '', allFooter.total_qty || 0]
      colWidths = [16, 18, 24, 20, 10]
    }
    // === 標題 + 搜尋條件區塊(置頂,merge 整列) ===
    const totalCols = headers.length
    const padTo = (arr) => {
      const a = arr.slice(0, totalCols)
      while (a.length < totalCols) a.push('')
      return a
    }
    const viewLabel = isDetail ? '明細' : '總計'
    const titleRow1 = '佳立特有限公司'
    const titleRow2 = `進貨紀錄查詢(${viewLabel})`
    const todayStr = dayjs().format('YYYYMMDD')
    const titleRow3 = `製表日期:${todayStr}`

    // 讀「上次搜尋成功時」的 snapshot
    const flt = lastFilters.value || snapshotFilters()
    const SEP = '    '
    const filterGroups = [
      [`建立時間:${formatYmdHm(flt.createdFrom) || '—'} ~ ${formatYmdHm(flt.createdTo) || '—'}`, `進退類型:${stockModeLabel(flt.stockMode)}`],
      [`商品型號區間:${flt.modelCodeFrom || '—'} ~ ${flt.modelCodeTo || '—'}`],
      [`庫點:${flt.customerIds.length ? flt.customerIds.map(customerNameOf).filter(Boolean).join('、') : '全部'}`],
      [`對帳品牌:${flt.brandIds.length ? flt.brandIds.map(brandNameOf).filter(Boolean).join('、') : '全部'}`],
    ]
    const filterLines = filterGroups.map((g) => g.join(SEP))

    const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]
    const offset = preRows.length

    const aoa = [...preRows, headers, ...data, footerRow]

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
    for (let i = 0; i < data.length; i++) {
      rowStyles[dataStart + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: center }
    }
    rowStyles[dataStart + data.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

    const fileName = `進貨紀錄查詢_${viewLabel}_${dayjs().format('YYYYMMDD_HHmmss')}`
    await exportExcel(aoa, fileName, {
      sheetName: isDetail ? '進貨紀錄_明細' : '進貨紀錄_總計',
      colWidths,
      merges,
      rowStyles,
      freeze: { rows: offset + 1 },
    })
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '匯出失敗')
  } finally {
    loading.value = false
  }
}

// === 列印 ===
function escapeHtml(s) {
  if (s == null) return ''
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

async function handlePrint() {
  loading.value = true
  try {
    const { rows: allRows, footer: allFooter } = await fetchAllForExport()
    if (!allRows.length) {
      ElMessage.warning('無資料可列印')
      return
    }
    const html = buildPrintHtml(allRows, allFooter, activeTab.value === 'detail')
    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'position:fixed;left:-9999px;width:0;height:0;border:none;'
    document.body.appendChild(iframe)
    const doc = iframe.contentDocument
    doc.open()
    doc.write(html)
    doc.close()
    iframe.contentWindow.focus()
    iframe.contentWindow.print()
    setTimeout(() => document.body.removeChild(iframe), 1000)
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '列印失敗')
  } finally {
    loading.value = false
  }
}

function buildPrintHtml(printRows, printFooter, isDetail) {
  const todayStr = dayjs().format('YYYY/MM/DD HH:mm')
  const totalQty = printFooter?.total_qty ?? 0
  const filterSummary = [
    `建立時間: ${formatYmdHm(filterCreatedFrom.value) || '—'} ~ ${formatYmdHm(filterCreatedTo.value) || '—'}`,
    `庫點: ${filterCustomerIds.value.length ? filterCustomerIds.value.map(customerNameOf).filter(Boolean).join('、') : '全部'}`,
    `對帳品牌: ${filterBrandIds.value.length ? filterBrandIds.value.map(brandNameOf).filter(Boolean).join('、') : '全部'}`,
    `型號: ${filterModelCodeFrom.value || '—'} ~ ${filterModelCodeTo.value || '—'}`,
    `進退類型: ${stockModeLabel(filterStockMode.value)}`,
    `檢視: ${isDetail ? '明細' : '總計'}`,
  ]
  let theadHtml, rowsHtml, tfootHtml, sizeColPx
  if (isDetail) {
    const maxOptCount = Math.max(MIN_SIZE_COLS, ...printRows.map((r) => (r.size_options || []).length))
    const baseRow = printRows.reduce((a, b) => ((b.size_options || []).length > (a.size_options || []).length ? b : a), printRows[0])
    const baseOpts = baseRow.size_options || []
    // A4 直式可用寬約 194mm,扣固定 5 欄 (24+22+30+28+10 = 114mm) 剩 ~80mm 給尺碼欄,均分後每格 ~5mm
    sizeColPx = `${Math.max(4, Math.floor(80 / maxOptCount))}mm`
    const sizeHeaders = Array.from({ length: maxOptCount }, (_, i) => `<th class="c-size">${escapeHtml(baseOpts[i]?.label || '')}</th>`).join('')
    const blankSizeCells = Array.from({ length: maxOptCount }, () => `<td class="c-size"></td>`).join('')
    theadHtml = `<tr>
      <th class="c-model">商品型號</th>
      <th class="c-stock-no">進貨單號</th>
      <th class="c-vendor">進貨廠商</th>
      <th class="c-date">進貨日期</th>
      <th class="c-qty">數量</th>
      ${sizeHeaders}
    </tr>`
    rowsHtml = printRows
      .map((r) => {
        const sizeCells = Array.from({ length: maxOptCount }, (_, i) => `<td class="c-size">${escapeHtml(getSizeQty(r, i) || '')}</td>`).join('')
        return `<tr>
          <td class="c-model">${escapeHtml(r.model_code)}</td>
          <td class="c-stock-no">${escapeHtml(r.stock_no)}</td>
          <td class="c-vendor">${escapeHtml(formatVendor(r))}</td>
          <td class="c-date">${escapeHtml(formatCreatedAt(r.created_at))}</td>
          <td class="c-qty">${r.total_qty}</td>
          ${sizeCells}
        </tr>`
      })
      .join('')
    tfootHtml = `<tr class="footer-row">
      <td class="c-model" colspan="4">合計</td>
      <td class="c-qty">${totalQty}</td>
      ${blankSizeCells}
    </tr>`
  } else {
    theadHtml = `<tr>
      <th class="c-model">商品型號</th>
      <th class="c-stock-no">進貨單號</th>
      <th class="c-vendor">進貨廠商</th>
      <th class="c-date">進貨日期</th>
      <th class="c-qty">數量</th>
    </tr>`
    rowsHtml = printRows
      .map(
        (r) => `<tr>
          <td class="c-model">${escapeHtml(r.model_code)}</td>
          <td class="c-stock-no">${escapeHtml(r.stock_no)}</td>
          <td class="c-vendor">${escapeHtml(formatVendor(r))}</td>
          <td class="c-date">${escapeHtml(formatCreatedAt(r.created_at))}</td>
          <td class="c-qty">${r.total_qty}</td>
        </tr>`,
      )
      .join('')
    tfootHtml = `<tr class="footer-row">
      <td class="c-model" colspan="4">合計</td>
      <td class="c-qty">${totalQty}</td>
    </tr>`
  }
  // 字級對齊「出貨單列印」(shipments.vue:782-846):body 16/title 25/header 16/data-table 15、尺碼 13
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>進貨紀錄查詢</title><style>
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; color: #333; font-size: ${isDetail ? '13px' : '15px'}; }
    .title { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:2px solid #333; padding-bottom:5px; margin-bottom:8px; }
    .title .doc { font-size:${isDetail ? '20px' : '22px'}; font-weight:bold; }
    .title .meta { font-size:14px; color:#666; }
    .filter-summary { font-size:13px; color:#444; margin-bottom:8px; line-height:1.6; }
    .filter-summary span { margin-right:12px; display:inline-block; }
    table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:${isDetail ? '13px' : '15px'}; }
    th, td { border:1px solid #555; padding:${isDetail ? '3px 4px' : '5px 6px'}; text-align:center; vertical-align:middle; word-break:break-all; }
    th { background:#eee; font-weight:bold; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    .c-model { width: ${isDetail ? '24mm' : '34mm'}; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .c-stock-no { width: ${isDetail ? '22mm' : '32mm'}; }
    .c-vendor { width: ${isDetail ? '30mm' : '54mm'}; text-align:left; }
    .c-date { width: ${isDetail ? '28mm' : '40mm'}; }
    .c-qty { width: ${isDetail ? '10mm' : '14mm'}; font-weight:bold; text-align:right; padding-right:6px; }
    .c-size { width: ${sizeColPx || '6mm'}; font-size: 12px; }
    tbody tr:nth-child(even) td { background:#fafafa; }
    .footer-row td { background:#f0f0f0 !important; font-weight:bold; border-top:2px solid #333; }
    .footer-row .c-qty { font-size:${isDetail ? '14px' : '16px'}; }
  </style></head><body>
    <div class="title">
      <div class="doc">進貨紀錄查詢${isDetail ? '(明細)' : '(總計)'}</div>
      <div class="meta">製表時間 ${todayStr} / 共 ${printRows.length} 筆</div>
    </div>
    <div class="filter-summary">
      ${filterSummary.map((s) => `<span>${escapeHtml(s)}</span>`).join('')}
    </div>
    <table>
      <thead>${theadHtml}</thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>${tfootHtml}</tfoot>
    </table>
  </body></html>`
}

onMounted(() => {
  loadOptions()
})
</script>

<template>
  <div class="page-purchase-record-query">
    <h2 class="page-title">進貨紀錄查詢</h2>

    <el-card shadow="never" class="filter-card">
      <el-row :gutter="10" class="filter-row">
        <el-col :span="8">
          <div class="filter-label">建立時間區間</div>
          <div class="date-range">
            <el-date-picker
              v-model="filterCreatedFrom"
              type="datetime"
              format="YYYY/MM/DD HH:mm"
              value-format="YYYYMMDDHHmm"
              placeholder=""
              :disabled="loading"
              class="dp"
              clearable
            />
            <span class="range-sep">~</span>
            <el-date-picker
              v-model="filterCreatedTo"
              type="datetime"
              format="YYYY/MM/DD HH:mm"
              value-format="YYYYMMDDHHmm"
              placeholder=""
              :disabled="loading"
              class="dp"
              clearable
            />
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-label">庫點</div>
          <el-select
            v-model="filterCustomerIds"
            placeholder="全部"
            clearable
            filterable
            multiple
            collapse-tags
            collapse-tags-tooltip
            :filter-method="branchFilterMethod"
            @visible-change="onBranchVisibleChange"
            :disabled="loading"
            class="w-full"
          >
            <el-option v-for="b in displayedBranchCustomers" :key="b.id" :label="`${b.code} ${b.name}`" :value="b.id" />
          </el-select>
        </el-col>
        <el-col :span="8">
          <div class="filter-label">商品型號區間</div>
          <div class="date-range">
            <el-input v-model="filterModelCodeFrom" placeholder="起" clearable :disabled="loading" @keydown.enter.prevent="doSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterModelCodeTo" placeholder="迄" clearable :disabled="loading" @keydown.enter.prevent="doSearch" />
          </div>
        </el-col>
      </el-row>
      <el-row :gutter="10" class="filter-row">
        <el-col :span="8">
          <div class="filter-label">對帳品牌</div>
          <el-select
            v-model="filterBrandIds"
            placeholder="全部"
            clearable
            filterable
            multiple
            collapse-tags
            collapse-tags-tooltip
            :disabled="loading"
            class="w-full"
          >
            <el-option v-for="b in brandOptions" :key="b.id" :label="`${b.code} - ${b.name}`" :value="b.id" />
          </el-select>
        </el-col>
        <el-col :span="4">
          <div class="filter-label">進退類型</div>
          <el-select v-model="filterStockMode" :disabled="loading" class="w-full">
            <el-option v-for="o in STOCK_MODE_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
        </el-col>
        <el-col :span="12" class="action-col">
          <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
          <el-button :disabled="loading" @click="resetSearch">清除</el-button>
          <el-button type="warning" :disabled="loading || !rows.length" @click="handlePrint">列印</el-button>
          <el-button type="success" :disabled="loading || !rows.length" @click="handleExport">匯出 Excel</el-button>
        </el-col>
      </el-row>
    </el-card>

    <el-tabs v-model="activeTab" class="prq-tabs">
      <el-tab-pane label="總計" name="summary" />
      <el-tab-pane label="明細" name="detail" />
    </el-tabs>

    <!-- 單一 table:統計與明細只差「明細」多 16 格尺碼欄。
         wrapper 永遠 mount,v-loading 才能穩定遮罩;空 / 未搜尋狀態用 el-empty 切換。
         fetchData 在 await 前清空 rows,搜尋中就是「空表 + spinner」,不會有舊資料殘留 -->
    <div
      ref="tableWrapRef"
      v-loading="loading"
      element-loading-text="搜尋中…"
      class="table-wrap"
      :class="{ 'table-wrap--loading': loading && !rows.length }"
    >
      <table v-if="rows.length" class="prq-table">
        <thead>
          <tr>
            <th class="col-model">商品型號</th>
            <th class="col-stock-no">進貨單號</th>
            <th class="col-vendor">進貨廠商</th>
            <th class="col-date">進貨日期</th>
            <th class="col-qty">數量</th>
            <template v-if="activeTab === 'detail'">
              <th v-for="ci in sizeColCount" :key="'sh-' + ci" class="col-size">
                {{ activeSizeOptions[ci - 1]?.label || '' }}
              </th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.stock_item_id"
            :class="{ 'row-selected': selectedStockItemId === row.stock_item_id, 'row-return': row.stock_mode === 2 }"
            @click="selectRow(row)"
          >
            <td class="col-model">{{ row.model_code }}</td>
            <td class="col-stock-no">{{ row.stock_no }}</td>
            <td class="col-vendor">{{ formatVendor(row) }}</td>
            <td class="col-date">{{ formatCreatedAt(row.created_at) }}</td>
            <td class="col-qty">{{ row.total_qty }}</td>
            <template v-if="activeTab === 'detail'">
              <td v-for="ci in sizeColCount" :key="'sq-' + row.stock_item_id + '-' + ci" class="col-size">
                {{ getSizeQty(row, ci - 1) || '' }}
              </td>
            </template>
          </tr>
        </tbody>
        <tfoot>
          <tr class="footer-row">
            <td class="col-model" colspan="4">合計(跨全部符合條件 {{ total }} 筆)</td>
            <td class="col-qty">{{ footer.total_qty }}</td>
            <template v-if="activeTab === 'detail'">
              <td v-for="ci in sizeColCount" :key="'ft-' + ci" class="col-size"></td>
            </template>
          </tr>
        </tfoot>
      </table>
      <el-empty v-else-if="!loading" :description="searched ? '無資料' : '請輸入條件後按搜尋'" />
    </div>

    <div class="page-bar">
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[50, 100, 200, 500]"
        layout="total, sizes, prev, pager, next"
        @current-change="handlePageChange"
        @size-change="handleSizeChange"
      />
    </div>
  </div>
</template>

<style scoped>
.page-purchase-record-query {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  height: 100%;
  max-width: 100%;
  overflow: hidden;
}
.page-title {
  font-size: 20px;
  font-weight: 600;
  margin: 0 0 12px;
  flex-shrink: 0;
}
.filter-card {
  margin-bottom: 6px;
  flex-shrink: 0;
}
.filter-card :deep(.el-card__body) {
  padding: 10px 12px;
}
.filter-row {
  margin-bottom: 6px;
}
.filter-row:last-child {
  margin-bottom: 0;
}
.filter-label {
  color: #606266;
  margin-bottom: 4px;
}
.date-range {
  display: flex;
  align-items: center;
  gap: 6px;
}
.date-range .dp {
  flex: 1;
  width: auto;
}
.range-sep {
  color: #909399;
}
.action-col {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  justify-content: flex-end;
}
.w-full {
  width: 100%;
}

.prq-tabs {
  flex-shrink: 0;
  margin-bottom: 0;
}
.prq-tabs :deep(.el-tabs__header) {
  margin: 0 0 4px;
}

.table-wrap {
  flex: 1;
  min-height: 0;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  overflow: auto;
}
.table-wrap--loading {
  min-height: 200px;
}
.prq-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  white-space: nowrap;
}
.prq-table th,
.prq-table td {
  padding: 6px 8px;
  border: 1px solid #e8e8e8;
  text-align: center;
}
.prq-table th {
  background: #fafafa;
  font-weight: 600;
  position: sticky;
  top: 0;
  z-index: 1;
  box-shadow: 0 1px 0 #e8e8e8;
}
.prq-table tbody tr {
  cursor: pointer;
}
.prq-table tbody tr:hover {
  background: #f5f7fa;
}
.prq-table tfoot {
  position: sticky;
  bottom: 0;
  z-index: 1;
}
.prq-table tfoot .footer-row td {
  background: #f5f5f5;
  font-weight: 600;
  border-top: 2px solid #ccc;
}
.row-selected {
  background: #ecf5ff;
}
.row-selected:hover {
  background: #d9ecff;
}
.row-selected td {
  background: #ecf5ff;
}
.row-return td {
  color: #c45656;
}
.col-model {
  min-width: 100px;
  text-align: left;
}
.col-stock-no {
  min-width: 110px;
}
.col-vendor {
  min-width: 140px;
  text-align: left;
}
.col-date {
  min-width: 140px;
}
.col-qty {
  min-width: 60px;
  font-weight: 600;
}
.col-size {
  min-width: 40px;
}

.page-bar {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
  flex-shrink: 0;
}
</style>
