<script setup>
import axios from 'axios'
import { getPurchaseOutstanding, stopPurchaseItems } from '@/api/purchaseOutstanding'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { today } from '@/utils/date'
import { useExcelExport } from '@/hooks/useExcelExport'
import dayjs from 'dayjs'

const optionsStore = useOptionsStore()
const { customersBind, vendorsBind } = useOptionsBindings()
const exportExcel = useExcelExport()

// === 篩選條件 ===
const filterDateFrom = ref('')
const filterDateTo = ref(today())
const filterDeliveryDateFrom = ref('')
const filterDeliveryDateTo = ref(today())
const filterLocationIds = ref([])
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterPurchaseNo = ref('')
const filterVendorIds = ref([])
const groupBy = ref('model')
const activeTab = ref('summary')

// === 下拉選項 ===
const vendors = computed(() => optionsStore.vendors)
// 廠商下拉:code 前綴優先,輸入 54 時 540/541 排在 054/154 前
const { displayed: displayedVendors, filterMethod: vendorFilterMethod, onVisibleChange: onVendorVisibleChange } = useCodeQueryFilter(vendors)
const customers = computed(() => optionsStore.customers)
const branchCustomers = computed(() => customers.value.filter((c) => c.branch_code))
// 採購庫點下拉:code 前綴優先,輸入 01 時 01 排在 0D001/0S001 前
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchCustomers)

// === 資料 ===
const searched = ref(false)
const loading = ref(false)
const rawRows = ref([])
const sizeGroups = ref([])
const maxColumns = ref(0)
const tableWrapRef = ref(null)

// 上次搜尋成功時的篩選 snapshot,匯出時用這個(避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    dateFrom: filterDateFrom.value,
    dateTo: filterDateTo.value,
    deliveryDateFrom: filterDeliveryDateFrom.value,
    deliveryDateTo: filterDeliveryDateTo.value,
    locationIds: [...filterLocationIds.value],
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    purchaseNo: filterPurchaseNo.value,
    vendorIds: [...filterVendorIds.value],
  }
}

// 以 identity 代替 index 記選中列，切換 tab / groupBy 時可自動對位
// {model_code, vendor_name, purchase_id, product_id}
// product_id 必須一起記，否則同一張 purchase 在不同型號 group 重複出現時對位錯到第一筆
const selectedKey = ref(null)

const selectedRowIdx = computed(() => {
  const key = selectedKey.value
  if (!key) return null
  if (activeTab.value === 'detail') {
    // 用 (purchase_id, product_id) 對位，因為同一張採購單可能有多筆型號各佔一列
    if (key.purchase_id != null && key.product_id != null) {
      const idx = rows.value.findIndex((r) => r.purchase_id === key.purchase_id && r.product_id === key.product_id)
      if (idx >= 0) return idx
    }
    if (key.purchase_id != null) {
      const idx = rows.value.findIndex((r) => r.purchase_id === key.purchase_id)
      if (idx >= 0) return idx
    }
    return null
  }
  const target = groupBy.value === 'vendor' ? key.vendor_name : key.model_code
  if (!target) return null
  const idx = rows.value.findIndex((r) => r.group_label === target)
  return idx >= 0 ? idx : null
})

// 尺碼組 lookup: code → options[]
const sizeGroupByCode = computed(() => {
  const map = {}
  for (const sg of sizeGroups.value) {
    map[sg.code] = sg.options || []
  }
  return map
})

// 預交日:沒填就 fallback 進貨日
function effectiveDate(r) {
  return r.expected_date || r.purchase_date || ''
}

// 群組聚合:取最早的 effective_date
function minEffectiveDate(items) {
  let min = ''
  for (const r of items) {
    const d = effectiveDate(r)
    if (!d) continue
    if (!min || d < min) min = d
  }
  return min
}

// 依 activeTab + groupBy 計算顯示 rows
const rows = computed(() => {
  if (activeTab.value === 'detail') {
    return rawRows.value.map((r) => ({
      group_label: r.model_code,
      sub_label: `#${r.vendor_name}(${r.purchase_no})`,
      size_group_code: r.size_group_code,
      sizes: r.sizes || {},
      total_qty: r.total_qty,
      total_amount: r.total_amount,
      purchase_id: r.purchase_id,
      purchase_no: r.purchase_no,
      vendor_id: r.vendor_id,
      vendor_code: r.vendor_code,
      vendor_name: r.vendor_name,
      product_id: r.product_id,
      model_code: r.model_code,
      product_name: r.product_name,
      expected_date: r.expected_date,
      purchase_date: r.purchase_date,
      effective_date: effectiveDate(r),
    }))
  }
  // summary：依 model_code 或 vendor_name 聚合
  const byKey = new Map()
  const orderKeys = []
  for (const r of rawRows.value) {
    const key = groupBy.value === 'vendor' ? r.vendor_name : r.model_code
    let agg = byKey.get(key)
    if (!agg) {
      agg = {
        group_label: key,
        product_name: groupBy.value === 'vendor' ? '' : r.product_name,
        size_group_code: r.size_group_code,
        sizes: {},
        total_qty: 0,
        total_amount: 0,
        vendor_name: r.vendor_name,
        vendor_code: r.vendor_code,
        model_code: r.model_code,
        items: [],
      }
      byKey.set(key, agg)
      orderKeys.push(key)
    }
    for (const [k, v] of Object.entries(r.sizes || {})) {
      agg.sizes[k] = (agg.sizes[k] || 0) + v
    }
    agg.total_qty += r.total_qty
    agg.total_amount += r.total_amount
    agg.items.push(r)
  }
  return orderKeys.map((k) => {
    const r = byKey.get(k)
    return {
      group_label: r.group_label,
      product_name: r.product_name,
      size_group_code: r.size_group_code,
      sizes: r.sizes,
      total_qty: r.total_qty,
      total_amount: r.total_amount,
      // 給 handleStop 用：該 group 內所有 (purchase_id, product_id) 對應的明細列
      stop_targets: r.items.map((i) => ({ purchase_id: i.purchase_id, product_id: i.product_id })),
      vendor_name: r.vendor_name,
      vendor_code: r.vendor_code,
      model_code: r.model_code,
      effective_date: minEffectiveDate(r.items),
    }
  })
})

const footer = computed(() => {
  const sizes = {}
  let total_qty = 0
  let total_amount = 0
  for (const r of rows.value) {
    for (const [k, v] of Object.entries(r.sizes || {})) {
      sizes[k] = (sizes[k] || 0) + v
    }
    total_qty += r.total_qty
    total_amount += r.total_amount
  }
  return { sizes, total_qty, total_amount }
})

// active 尺碼 header：選中行時顯示該行尺碼組的 label，否則用最常出現的組
const headerSizeOptions = computed(() => {
  if (selectedRowIdx.value !== null) {
    const row = rows.value[selectedRowIdx.value]
    if (row?.size_group_code && sizeGroupByCode.value[row.size_group_code]) {
      return sizeGroupByCode.value[row.size_group_code]
    }
  }
  const freq = {}
  for (const r of rows.value) {
    if (r.size_group_code) freq[r.size_group_code] = (freq[r.size_group_code] || 0) + 1
  }
  let bestCode = ''
  let bestCount = 0
  for (const [code, count] of Object.entries(freq)) {
    if (count > bestCount) {
      bestCode = code
      bestCount = count
    }
  }
  return bestCode ? sizeGroupByCode.value[bestCode] || [] : []
})

const positionColumns = computed(() => {
  const cols = []
  for (let i = 0; i < maxColumns.value; i++) {
    const opt = headerSizeOptions.value[i]
    cols.push({ position: i + 1, label: opt?.label || '' })
  }
  return cols
})

async function loadOptions() {
  await optionsStore.load()
}

function buildParams() {
  const params = {}
  if (filterDateFrom.value) params.date_from = filterDateFrom.value
  if (filterDateTo.value) params.date_to = filterDateTo.value
  if (filterDeliveryDateFrom.value) params.expected_from = filterDeliveryDateFrom.value
  if (filterDeliveryDateTo.value) params.expected_to = filterDeliveryDateTo.value
  if (filterVendorIds.value.length) params.vendor_id = filterVendorIds.value
  if (filterLocationIds.value.length) params.customer_id = filterLocationIds.value
  if (filterModelCodeFrom.value.trim()) params.model_code_from = filterModelCodeFrom.value.trim()
  if (filterModelCodeTo.value.trim()) params.model_code_to = filterModelCodeTo.value.trim()
  if (filterPurchaseNo.value) params.purchase_no = filterPurchaseNo.value
  return params
}

async function fetchData() {
  if (loading.value) return
  searched.value = true
  loading.value = true
  selectedKey.value = null
  rawRows.value = []
  try {
    const res = await getPurchaseOutstanding(buildParams())
    const data = res.Data || {}
    sizeGroups.value = data.size_groups || []
    maxColumns.value = data.max_columns || 0
    rawRows.value = data.rows || []
    lastFilters.value = snapshotFilters()
  } catch (err) {
    if (axios.isCancel(err)) return
    sizeGroups.value = []
    maxColumns.value = 0
    rawRows.value = []
    ElMessage.error(err.response?.data?.Message || '載入未交統計失敗')
  } finally {
    loading.value = false
  }
}

// 切換 tab/groupBy 後把當前選中列捲回可視範圍
watch([groupBy, activeTab], async () => {
  await nextTick()
  scrollSelectedIntoView()
})

function scrollSelectedIntoView() {
  const wrap = tableWrapRef.value
  if (!wrap) return
  const idx = selectedRowIdx.value
  if (idx === null || idx < 0) {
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

function resetSearch() {
  filterDateFrom.value = ''
  filterDateTo.value = today()
  filterDeliveryDateFrom.value = ''
  filterDeliveryDateTo.value = today()
  filterLocationIds.value = []
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterPurchaseNo.value = ''
  filterVendorIds.value = []
  searched.value = false
  rawRows.value = []
  sizeGroups.value = []
  maxColumns.value = 0
  selectedKey.value = null
  lastFilters.value = null
}

onMounted(() => {
  loadOptions()
})

function selectRow(idx) {
  if (selectedRowIdx.value === idx) {
    selectedKey.value = null
    return
  }
  const row = rows.value[idx]
  if (!row) return
  if (activeTab.value === 'detail') {
    selectedKey.value = {
      model_code: row.model_code || row.group_label,
      vendor_name: row.vendor_name,
      purchase_id: row.purchase_id,
      product_id: row.product_id,
    }
  } else if (groupBy.value === 'vendor') {
    selectedKey.value = {
      model_code: null,
      vendor_name: row.group_label,
      purchase_id: null,
    }
  } else {
    selectedKey.value = {
      model_code: row.group_label,
      vendor_name: null,
      purchase_id: null,
    }
  }
}

// === 停交 ===
const stopBtnLabel = '停交商品'

async function handleStop() {
  if (selectedRowIdx.value === null) {
    ElMessage.warning('請先選擇一列')
    return
  }
  const row = rows.value[selectedRowIdx.value]

  if (activeTab.value === 'detail') {
    const purchaseNo = row.purchase_no
    try {
      await ElMessageBox.confirm(`確定要停交採購單「${purchaseNo}」的型號「${row.model_code}」嗎？`, '確認停交', { type: 'warning' })
    } catch {
      return // 使用者取消
    }
    try {
      await stopPurchaseItems(row.purchase_id, [row.product_id])
      ElMessage.success('停交成功')
      fetchData()
    } catch (err) {
      ElMessage.error(err.response?.data?.Message || '停交失敗')
    }
  } else {
    // summary 列：依 (purchase_id, product_id) 集合分組，每個 purchase 一次呼叫
    const targets = row.stop_targets || []
    if (!targets.length) return
    const byPurchase = new Map()
    for (const t of targets) {
      if (!t.purchase_id || !t.product_id) continue
      const arr = byPurchase.get(t.purchase_id) || []
      if (!arr.includes(t.product_id)) arr.push(t.product_id)
      byPurchase.set(t.purchase_id, arr)
    }
    if (!byPurchase.size) return
    try {
      await ElMessageBox.confirm(`確定要停交「${row.group_label}」相關的 ${byPurchase.size} 張採購單嗎？`, '確認停交', { type: 'warning' })
    } catch {
      return // 使用者取消
    }
    try {
      let failCount = 0
      for (const [purchaseId, productIds] of byPurchase) {
        try {
          await stopPurchaseItems(purchaseId, productIds)
        } catch {
          failCount++
        }
      }
      if (failCount) {
        ElMessage.warning(`${byPurchase.size - failCount} 張成功，${failCount} 張失敗`)
      } else {
        ElMessage.success('停交成功')
      }
      fetchData()
    } catch {
      // cancelled
    }
  }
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
  return v.code ? `${v.code} ${v.short_name || v.name}` : v.short_name || v.name
}
function branchCustomerNameOf(id) {
  const c = branchCustomers.value.find((x) => x.id === id)
  if (!c) return ''
  return c.code ? `${c.code} ${c.short_name || c.name}` : c.short_name || c.name
}

// === 匯出 Excel ===
async function handleExport() {
  if (!rows.value.length) {
    ElMessage.warning('沒有可匯出的資料')
    return
  }

  const f = footer.value
  const isDetail = activeTab.value === 'detail'
  const isVendorMode = groupBy.value === 'vendor'

  // 統計 / 明細 都套同一條多列段碼 header pattern(對齊 inventory C411 + 訂貨統計分頁):
  // 每個 size_group_code 各佔一列 header、顯示該組 labels;非 size label 欄(左/右)跨 N 列 merge;
  // 凍結 N 行 + 左側識別欄;整表置中、第一列 header 拉高
  // 註:訂貨明細是 header/order/subtotal 三段式所以不套此 pattern,採購明細是平展可直接套
  const groupCodes = []
  const groupOptsMap = new Map()
  for (const r of rows.value) {
    const code = r.size_group_code
    if (!code || groupOptsMap.has(code)) continue
    groupOptsMap.set(code, sizeGroupByCode.value[code] || [])
    groupCodes.push(code)
  }
  if (!groupCodes.length) {
    groupCodes.push('')
    groupOptsMap.set('', headerSizeOptions.value || [])
  }
  const maxGroupLen = Math.max(0, ...Array.from(groupOptsMap.values()).map((o) => o.length))
  const maxSize = Math.max(maxGroupLen, maxColumns.value || 0)
  const padLabels = (opts) => {
    const arr = (opts || []).slice(0, maxSize).map((o) => o?.label || '')
    while (arr.length < maxSize) arr.push('')
    return arr
  }
  const sizeValuesPadded = (sizes) => {
    const arr = []
    for (let i = 1; i <= maxSize; i++) arr.push(sizes?.[String(i)] || '')
    return arr
  }

  // leftLabels / dataLeftCells / colWidths 依 mode 變化:
  // - 統計 依廠商:[廠商]                  最小寬 18
  // - 統計 依型號:[商品型號, 品名]         最小寬 14, 18
  // - 明細      :[商品型號, 廠商(採購單號)] 最小寬 14, 22(永遠以型號為主軸,fileSuffix 才看 isVendorMode)
  // 寬度會依實際資料長度 auto-fit(CJK 算 2.2 單位、ASCII 算 1.2,padding 2、上限 80)
  let leftLabels, dataLeftCells, minLeftWidths, fileSuffix
  if (!isDetail && isVendorMode) {
    leftLabels = ['廠商']
    dataLeftCells = (r) => [r.group_label]
    minLeftWidths = [18]
    fileSuffix = '依廠商'
  } else if (!isDetail && !isVendorMode) {
    leftLabels = ['商品型號', '品名']
    dataLeftCells = (r) => [r.group_label, r.product_name || '']
    minLeftWidths = [14, 18]
    fileSuffix = '依型號'
  } else {
    leftLabels = ['商品型號', '廠商(採購單號)']
    dataLeftCells = (r) => [r.group_label, r.sub_label || '']
    minLeftWidths = [14, 22]
    fileSuffix = isVendorMode ? '依廠商_明細' : '依型號_明細'
  }
  // 估算字元寬:CJK / 全形 ≈ 2.2 單位,半形 ≈ 1.2 單位
  const cjkRe = /[一-鿿　-〿＀-￯]/
  const cellWidth = (s) => {
    if (s == null) return 0
    let w = 0
    for (const ch of String(s)) w += cjkRe.test(ch) ? 2.2 : 1.2
    return w
  }
  const leftColWidths = leftLabels.map((label, i) => {
    let max = Math.max(minLeftWidths[i], cellWidth(label) + 2)
    for (const r of rows.value) {
      const w = cellWidth(dataLeftCells(r)[i]) + 2
      if (w > max) max = w
    }
    return Math.min(80, Math.ceil(max))
  })
  const rightLabels = ['總量', '金額', '預交日']
  const leftBlank = leftLabels.map(() => '')
  const rightBlank = rightLabels.map(() => '')

  const N = groupCodes.length
  const headerRows = groupCodes.map((code, i) =>
    i === 0
      ? [...leftLabels, code, ...padLabels(groupOptsMap.get(code)), ...rightLabels]
      : [...leftBlank, code, ...padLabels(groupOptsMap.get(code)), ...rightBlank],
  )
  const dataRowsBuilt = rows.value.map((r) => [
    ...dataLeftCells(r),
    r.size_group_code || '',
    ...sizeValuesPadded(r.sizes),
    r.total_qty ?? '',
    r.total_amount ?? '',
    r.effective_date || '',
  ])
  const footerLeft = leftLabels.map((_, i) => (i === 0 ? '合計' : ''))
  const footerRowBuilt = [...footerLeft, '', ...sizeValuesPadded(f.sizes), f.total_qty, f.total_amount, '']

  // === 標題 + 搜尋條件區塊(置頂,merge 整列) ===
  const totalCols = leftLabels.length + 1 + maxSize + rightLabels.length
  const padTo = (arr) => {
    const a = arr.slice(0, totalCols)
    while (a.length < totalCols) a.push('')
    return a
  }
  const viewLabel = isDetail ? '採購未交明細' : '採購未交總計'
  const groupLabel = isVendorMode ? '依廠商' : '依型號'
  const titleRow1 = '佳立特有限公司'
  const titleRow2 = `${viewLabel}(${groupLabel})`
  const todayStr = dayjs().format('YYYYMMDD')
  const titleRow3 = `製表日期:${todayStr}`

  // 讀「上次搜尋成功時」的 snapshot,避免改 UI 沒重搜就匯出造成條件 / 結果不一致
  const flt = lastFilters.value || snapshotFilters()
  const SEP = '    '
  const filterGroups = [
    [
      `採購日期:${formatYmd(flt.dateFrom) || '—'} ~ ${formatYmd(flt.dateTo) || '—'}`,
      `預交日:${formatYmd(flt.deliveryDateFrom) || '—'} ~ ${formatYmd(flt.deliveryDateTo) || '—'}`,
    ],
    [`型號區間:${flt.modelCodeFrom || '—'} ~ ${flt.modelCodeTo || '—'}`, `採購單號:${flt.purchaseNo || '全部'}`],
    [`廠商:${flt.vendorIds.length ? flt.vendorIds.map(vendorNameOf).filter(Boolean).join('、') : '全部'}`],
    [`採購庫點:${flt.locationIds.length ? flt.locationIds.map(branchCustomerNameOf).filter(Boolean).join('、') : '全部'}`],
  ]
  const filterLines = filterGroups.map((g) => g.join(SEP))

  const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]
  const offset = preRows.length

  // === Merges(段碼 header merges +offset) ===
  const tableMerges = []
  if (N > 1) {
    for (let c = 0; c < leftLabels.length; c++) {
      tableMerges.push({ s: { r: 0, c }, e: { r: N - 1, c } })
    }
    const rightStart = leftLabels.length + 1 + maxSize
    for (let c = 0; c < rightLabels.length; c++) {
      tableMerges.push({ s: { r: 0, c: rightStart + c }, e: { r: N - 1, c: rightStart + c } })
    }
  }
  const preMerges = preRows.map((_, r) => ({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } }))
  const merges = [...preMerges, ...tableMerges.map((m) => ({ s: { r: m.s.r + offset, c: m.s.c }, e: { r: m.e.r + offset, c: m.e.c } }))]

  const freeze = { rows: offset + N, cols: leftLabels.length }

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
  for (let i = 0; i < N; i++) {
    rowStyles[offset + i] =
      i === 0
        ? { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center, height: 24 }
        : { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
  }
  for (let i = 0; i < dataRowsBuilt.length; i++) {
    rowStyles[offset + N + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: center }
  }
  rowStyles[offset + N + dataRowsBuilt.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

  // 碼 5、size 5、總量 7、金額 10、預交日 12
  const colWidths = [...leftColWidths, 5, ...Array(maxSize).fill(5), 7, 10, 12]

  const aoa = [...preRows, ...headerRows, ...dataRowsBuilt, footerRowBuilt]
  const fileName = `採購未交統計_${fileSuffix}_${dayjs().format('YYYYMMDD_HHmmss')}`
  await exportExcel(aoa, fileName, { sheetName: '採購未交統計', merges, freeze, rowStyles, colWidths })
}
</script>

<template>
  <div class="page-outstanding">
    <h2 class="page-title">採購未交統計</h2>

    <!-- 搜尋區 -->
    <el-card shadow="never" class="filter-card">
      <el-row :gutter="10" class="filter-row">
        <el-col :span="6">
          <div class="filter-label">日期區間</div>
          <div class="date-range">
            <el-input v-model="filterDateFrom" placeholder="起 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            <span class="range-sep">~</span>
            <el-input v-model="filterDateTo" placeholder="迄 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
          </div>
        </el-col>
        <el-col :span="6">
          <div class="filter-label">預交日期</div>
          <div class="date-range">
            <el-input v-model="filterDeliveryDateFrom" placeholder="起 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            <span class="range-sep">~</span>
            <el-input v-model="filterDeliveryDateTo" placeholder="迄 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
          </div>
        </el-col>
        <el-col :span="6">
          <div class="filter-label">採購庫點</div>
          <el-select
            v-model="filterLocationIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :filter-method="branchFilterMethod"
            @visible-change="onBranchVisibleChange"
            placeholder="全部"
            :disabled="loading"
            class="w-full"
            v-bind="customersBind"
          >
            <el-option v-for="c in displayedBranchCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
          </el-select>
        </el-col>
        <el-col :span="6">
          <div class="filter-label">採購單號</div>
          <el-input v-model="filterPurchaseNo" placeholder="輸入關鍵字搜尋" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
        </el-col>
      </el-row>
      <el-row :gutter="10" class="filter-row">
        <el-col :span="6">
          <div class="filter-label">型號</div>
          <div class="date-range">
            <el-input v-model="filterModelCodeFrom" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            <span class="range-sep">~</span>
            <el-input v-model="filterModelCodeTo" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
          </div>
        </el-col>
        <el-col :span="6">
          <div class="filter-label">廠商</div>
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
            class="w-full"
            v-bind="vendorsBind"
          >
            <el-option v-for="v in displayedVendors" :key="v.id" :label="`${v.short_name || v.name} (${v.code})`" :value="v.id" />
          </el-select>
        </el-col>
        <el-col :span="12" class="action-col">
          <el-button type="primary" :loading="loading" @click="fetchData">搜尋</el-button>
          <el-button :disabled="loading" @click="resetSearch">清除</el-button>
          <el-button type="success" :disabled="loading || !rows.length" @click="handleExport">匯出 Excel</el-button>
          <el-button type="warning" :disabled="loading || selectedRowIdx === null" @click="handleStop">{{ stopBtnLabel }}</el-button>
        </el-col>
      </el-row>
    </el-card>

    <!-- 分組統計 -->
    <div class="group-bar">
      <el-radio-group v-model="groupBy">
        <el-radio value="model">依型號</el-radio>
        <el-radio value="vendor">依廠商</el-radio>
      </el-radio-group>
    </div>

    <!-- Tabs -->
    <el-tabs v-model="activeTab" class="outstanding-tabs">
      <el-tab-pane label="未交統計" name="summary" />
      <el-tab-pane label="未交明細" name="detail" />
    </el-tabs>

    <!-- Table -->
    <div
      v-if="searched"
      ref="tableWrapRef"
      v-loading="loading"
      element-loading-text="搜尋中…"
      class="table-wrap"
      :class="{ 'table-wrap--loading': loading && !rows.length }"
    >
      <table v-if="rows.length" class="os-table">
        <thead>
          <tr>
            <th class="col-group">{{ activeTab === 'detail' ? '商品型號' : groupBy === 'vendor' ? '廠商' : '商品型號' }}</th>
            <th v-if="activeTab !== 'detail' && groupBy === 'model'" class="col-name">品名</th>
            <th v-if="activeTab === 'detail'" class="col-sub">廠商(採購單號)</th>
            <th class="col-code">碼</th>
            <th v-for="col in positionColumns" :key="col.position" class="col-size">{{ col.label }}</th>
            <th class="col-qty">總量</th>
            <th class="col-amt">金額</th>
            <th class="col-exp">預交日</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in rows" :key="idx" :class="{ 'row-selected': selectedRowIdx === idx }" @click="selectRow(idx)">
            <td class="col-group">{{ row.group_label }}</td>
            <td v-if="activeTab !== 'detail' && groupBy === 'model'" class="col-name">{{ row.product_name || '' }}</td>
            <td v-if="activeTab === 'detail'" class="col-sub">{{ row.sub_label }}</td>
            <td class="col-code">{{ row.size_group_code }}</td>
            <td v-for="col in positionColumns" :key="col.position" class="col-size">
              {{ row.sizes[String(col.position)] || '' }}
            </td>
            <td class="col-qty">{{ row.total_qty }}</td>
            <td class="col-amt">{{ row.total_amount }}</td>
            <td class="col-exp">{{ row.effective_date || '' }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="footer-row">
            <td class="col-group">合計</td>
            <td v-if="activeTab !== 'detail' && groupBy === 'model'" class="col-name" />
            <td v-if="activeTab === 'detail'" />
            <td class="col-code" />
            <td v-for="col in positionColumns" :key="col.position" class="col-size">
              {{ footer.sizes[String(col.position)] || '' }}
            </td>
            <td class="col-qty">{{ footer.total_qty }}</td>
            <td class="col-amt">{{ footer.total_amount }}</td>
            <td class="col-exp" />
          </tr>
        </tfoot>
      </table>
      <el-empty v-else-if="!loading" description="無未交資料" />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.page-outstanding {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-width: 100%;
  overflow: hidden;
}
.page-outstanding :deep(.page-title) {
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

  .date-range {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .range-sep {
    color: #999;
  }
}

.w-full {
  width: 100%;
}

.action-col {
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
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

.outstanding-tabs {
  flex-shrink: 0;
  margin-bottom: 0;
}
.outstanding-tabs :deep(.el-tabs__header) {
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

.os-table {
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

  .col-group {
    text-align: left;
    min-width: 120px;
    font-weight: 600;
  }

  .col-name {
    text-align: left;
    min-width: 160px;
  }

  .col-sub {
    text-align: left;
    min-width: 200px;
  }

  .col-code {
    min-width: 40px;
  }

  .col-size {
    min-width: 40px;
  }

  .col-qty {
    min-width: 60px;
    font-weight: 600;
  }

  .col-amt {
    min-width: 80px;
    text-align: right;
  }

  .col-exp {
    min-width: 90px;
    text-align: center;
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

  .row-selected {
    background: #ecf5ff;
  }

  tbody tr {
    cursor: pointer;
    &:hover {
      background: #f5f7fa;
    }
    &.row-selected:hover {
      background: #d9ecff;
    }
  }
}
</style>
