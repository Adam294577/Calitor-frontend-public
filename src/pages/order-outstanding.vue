<script setup>
import axios from 'axios'
import { getOrderOutstanding, stopOrderItems } from '@/api/orderOutstanding'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { today } from '@/utils/date'
import { useExcelExport } from '@/hooks/useExcelExport'
import dayjs from 'dayjs'

const optionsStore = useOptionsStore()
const { customersBind } = useOptionsBindings()
const exportExcel = useExcelExport()

// === 篩選條件 ===
const filterDateFrom = ref('')
const filterDateTo = ref(today())
const filterCustomerIds = ref([])
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterExpectedFrom = ref('')
const filterExpectedTo = ref(today())
const groupBy = ref('model')
const activeTab = ref('summary')

// === UI 狀態 ===
const showFilter = ref(true) // 搜尋 card 收合/展開(預設展開,純手動切換)

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)

// === 資料 ===
const searched = ref(false)
const loading = ref(false)
const rawRows = ref([]) // 後端只回 detail 級資料，統計由 computed 聚合
const sizeGroups = ref([])
const maxColumns = ref(0)
const tableWrapRef = ref(null)

// 上次搜尋成功時的篩選 snapshot,匯出時用這個(避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    dateFrom: filterDateFrom.value,
    dateTo: filterDateTo.value,
    customerIds: [...filterCustomerIds.value],
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    expectedFrom: filterExpectedFrom.value,
    expectedTo: filterExpectedTo.value,
  }
}

// 以 identity 代替 index 記選中列，切換 tab / groupBy 時可自動對位
// {model_code, customer_name, order_id, product_id}
// product_id 必須一起記，否則同一張 order 在不同型號 group 重複出現時對位錯到第一筆
const selectedKey = ref(null)

const selectedRowIdx = computed(() => {
  const key = selectedKey.value
  if (!key) return null
  if (activeTab.value === 'detail') {
    // 訂單列：用 (order_id, product_id) 對位，因為同一張 order 可能在不同型號 group 各出現一筆
    if (key.order_id != null) {
      const idx = rows.value.findIndex(
        (r) => r._kind === 'order' && r.order_id === key.order_id && (key.product_id == null || r.product_id === key.product_id),
      )
      if (idx >= 0) return idx
    }
    // 標題列：依目前 groupBy 用 model_code 或 customer_name 對位
    const isCustomerMode = groupBy.value === 'customer'
    if (isCustomerMode && key.customer_name) {
      const idx = rows.value.findIndex((r) => r._kind === 'header' && r.customer_name === key.customer_name)
      if (idx >= 0) return idx
    }
    if (!isCustomerMode && key.model_code) {
      const idx = rows.value.findIndex((r) => r._kind === 'header' && r.model_code === key.model_code)
      if (idx >= 0) return idx
    }
    // fallback：在訂單列裡找型號/客戶第一筆
    if (key.model_code) {
      const idx = rows.value.findIndex((r) => r._kind === 'order' && r.model_code === key.model_code)
      if (idx >= 0) return idx
    }
    if (key.customer_name) {
      const idx = rows.value.findIndex((r) => r._kind === 'order' && r.customer_name === key.customer_name)
      if (idx >= 0) return idx
    }
    return null
  }
  const target = groupBy.value === 'customer' ? key.customer_name : key.model_code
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

// 取某尺碼組第 position(1-based) 個 option 的 label;查無回空字串
// 明細標題列用此依「該列自己的 size_group_code」顯示正確 label(避免共用全域組造成尺碼錯位)
function sizeLabelAt(code, position) {
  return sizeGroupByCode.value[code]?.[position - 1]?.label || ''
}

// 訂單明細的 supplement 標記：1=舖→@、2=補→#、其他空字串
function supplementMark(s) {
  if (s === 1) return '@'
  if (s === 2) return '#'
  return ''
}

// 預交日:沒填就 fallback 訂貨日
function effectiveDate(r) {
  return r.expected_date || r.order_date || ''
}

// 群組聚合:取最早的 effective_date (代表下一張要交的)
function minEffectiveDate(items) {
  let min = ''
  for (const r of items) {
    const d = effectiveDate(r)
    if (!d) continue
    if (!min || d < min) min = d
  }
  return min
}

// 明細模式給「列印」用的扁平結構（沿用舊版每張訂單一列）
const flatDetailRows = computed(() =>
  rawRows.value.map((r) => ({
    group_label: r.model_code,
    sub_label: `${supplementMark(r.supplement)}${r.customer_name}(${r.order_no})`,
    size_group_code: r.size_group_code,
    sizes: r.sizes || {},
    total_qty: r.total_qty,
    total_amount: r.total_amount,
    order_id: r.order_id,
    order_no: r.order_no,
    customer_code: r.customer_code,
    customer_name: r.customer_name,
    brand_name: r.brand_name,
    expected_date: r.expected_date,
    order_date: r.order_date,
    effective_date: effectiveDate(r),
  })),
)

// 依 activeTab + groupBy 計算顯示 rows
const rows = computed(() => {
  if (activeTab.value === 'detail') {
    // 三段式：型號/客戶 標題列 + 各訂單列 + 小計列
    const isCustomerMode = groupBy.value === 'customer'
    const groupKeyFn = isCustomerMode ? (r) => r.customer_code || r.customer_name : (r) => r.model_code

    const groupsMap = new Map()
    const groupOrder = []
    for (const r of rawRows.value) {
      const key = groupKeyFn(r)
      let g = groupsMap.get(key)
      if (!g) {
        g = { key, items: [], firstRow: r, sizes: {}, total_qty: 0, total_amount: 0 }
        groupsMap.set(key, g)
        groupOrder.push(key)
      }
      g.items.push(r)
      for (const [k, v] of Object.entries(r.sizes || {})) {
        g.sizes[k] = (g.sizes[k] || 0) + v
      }
      g.total_qty += r.total_qty
      g.total_amount += r.total_amount
    }

    if (isCustomerMode) {
      groupOrder.sort((a, b) => {
        const ga = groupsMap.get(a).firstRow
        const gb = groupsMap.get(b).firstRow
        return (ga.customer_code || '').localeCompare(gb.customer_code || '')
      })
    }

    const result = []
    for (const key of groupOrder) {
      const g = groupsMap.get(key)
      const fr = g.firstRow
      const groupDate = minEffectiveDate(g.items)
      // 標題列（客戶/型號彙總，不適用 supplement → 不加前綴）
      result.push({
        _kind: 'header',
        group_label: isCustomerMode ? fr.customer_name : fr.model_code,
        sub_label: '',
        size_group_code: fr.size_group_code,
        sizes: g.sizes,
        total_qty: g.total_qty,
        total_amount: g.total_amount,
        model_code: fr.model_code,
        customer_name: fr.customer_name,
        // 標題列代表整個型號/客戶 → 給 handleStop 用 (order_id, product_id) 集合逐列停貨
        stop_targets: g.items.map((i) => ({ order_id: i.order_id, product_id: i.product_id })),
        effective_date: groupDate,
      })
      // 客戶/明細列
      for (const r of g.items) {
        result.push({
          _kind: 'order',
          group_label: '',
          sub_label: isCustomerMode ? `${r.model_code}(${r.order_no})` : `${supplementMark(r.supplement)}${r.customer_name}(${r.order_no})`,
          size_group_code: '',
          sizes: r.sizes || {},
          total_qty: r.total_qty,
          total_amount: r.total_amount,
          order_id: r.order_id,
          order_no: r.order_no,
          customer_code: r.customer_code,
          customer_name: r.customer_name,
          brand_name: r.brand_name,
          expected_date: r.expected_date,
          order_date: r.order_date,
          model_code: r.model_code,
          product_id: r.product_id,
          effective_date: effectiveDate(r),
        })
      }
      // 小計列
      result.push({
        _kind: 'subtotal',
        group_label: '',
        sub_label: '小計',
        size_group_code: '',
        sizes: g.sizes,
        total_qty: g.total_qty,
        total_amount: g.total_amount,
        effective_date: groupDate,
      })
    }
    return result
  }
  // summary：依 model_code 或 customer_name 聚合，排序沿用後端的插入順序 (型號 natural sort)
  const byKey = new Map()
  const orderKeys = []
  for (const r of rawRows.value) {
    const key = groupBy.value === 'customer' ? r.customer_name : r.model_code
    let agg = byKey.get(key)
    if (!agg) {
      agg = {
        group_label: key,
        size_group_code: r.size_group_code, // 用首筆的 size_group（UI 選中列時會切換 header）
        sizes: {},
        total_qty: 0,
        total_amount: 0,
        brand_name: r.brand_name,
        customer_code: r.customer_code,
        customer_name: r.customer_name,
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
      size_group_code: r.size_group_code,
      sizes: r.sizes,
      total_qty: r.total_qty,
      total_amount: r.total_amount,
      // 給 handleStop 用：該 group 內所有 (order_id, product_id) 對應的明細列
      stop_targets: r.items.map((i) => ({ order_id: i.order_id, product_id: i.product_id })),
      brand_name: r.brand_name,
      customer_code: r.customer_code,
      customer_name: r.customer_name,
      effective_date: minEffectiveDate(r.items),
    }
  })
})

const footer = computed(() => {
  const sizes = {}
  let total_qty = 0
  let total_amount = 0
  // 明細模式 rows 是「標題+訂單+小計」三段式，從 rawRows 加總避免重複計算
  const source = activeTab.value === 'detail' ? rawRows.value : rows.value
  for (const r of source) {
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
  if (filterCustomerIds.value.length) params.customer_id = filterCustomerIds.value
  if (filterModelCodeFrom.value.trim()) params.model_code_from = filterModelCodeFrom.value.trim()
  if (filterModelCodeTo.value.trim()) params.model_code_to = filterModelCodeTo.value.trim()
  if (filterExpectedFrom.value) params.expected_from = filterExpectedFrom.value
  if (filterExpectedTo.value) params.expected_to = filterExpectedTo.value
  return params
}

async function fetchData() {
  if (loading.value) return
  searched.value = true
  loading.value = true
  selectedKey.value = null
  rawRows.value = []
  try {
    const res = await getOrderOutstanding(buildParams())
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
  // 置中，扣掉 sticky header/footer 的高度會更準，但一般置中已夠用
  wrap.scrollTop = trTopInWrap - wrap.clientHeight / 2 + trRect.height / 2
}

function resetSearch() {
  filterDateFrom.value = ''
  filterDateTo.value = today()
  filterCustomerIds.value = []
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterExpectedFrom.value = ''
  filterExpectedTo.value = today()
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
  const row = rows.value[idx]
  if (!row) return
  // 三段式：小計列不可選（標題列代表整個型號/客戶，可選）
  if (activeTab.value === 'detail' && row._kind === 'subtotal') return
  if (selectedRowIdx.value === idx) {
    selectedKey.value = null
    return
  }
  if (activeTab.value === 'detail') {
    if (row._kind === 'header') {
      // 標題列 → 選整個型號 (依型號) 或整個客戶 (依客戶)
      const isCustomerMode = groupBy.value === 'customer'
      selectedKey.value = {
        model_code: isCustomerMode ? null : row.model_code,
        customer_name: isCustomerMode ? row.customer_name : null,
        order_id: null,
      }
    } else {
      selectedKey.value = {
        model_code: row.model_code,
        customer_name: row.customer_name,
        order_id: row.order_id,
        product_id: row.product_id,
      }
    }
  } else if (groupBy.value === 'customer') {
    selectedKey.value = {
      model_code: null,
      customer_name: row.group_label,
      order_id: null,
    }
  } else {
    selectedKey.value = {
      model_code: row.group_label,
      customer_name: null,
      order_id: null,
    }
  }
}

// === 停貨 ===
const stopBtnLabel = '停交商品'

async function handleStop() {
  if (selectedRowIdx.value === null) {
    ElMessage.warning('請先選擇一列')
    return
  }
  const row = rows.value[selectedRowIdx.value]
  // 明細 + 訂單列：停該訂單的單一商品列；其餘 (明細標題列 / 統計列) 走批次停貨多列
  const isSingle = activeTab.value === 'detail' && row._kind === 'order'

  if (isSingle) {
    const orderNo = row.order_no
    try {
      await ElMessageBox.confirm(`確定要停貨訂單「${orderNo}」的型號「${row.model_code}」嗎？`, '確認停貨', { type: 'warning' })
    } catch {
      return // 使用者取消
    }
    try {
      await stopOrderItems(row.order_id, [row.product_id])
      ElMessage.success('停貨成功')
      fetchData()
    } catch (err) {
      ElMessage.error(err.response?.data?.Message || '停貨失敗')
    }
  } else {
    // 標題列 / 統計列：依 (order_id, product_id) 集合分組，每個 order 一次呼叫
    const targets = row.stop_targets || []
    if (!targets.length) return
    const byOrder = new Map()
    for (const t of targets) {
      if (!t.order_id || !t.product_id) continue
      const arr = byOrder.get(t.order_id) || []
      if (!arr.includes(t.product_id)) arr.push(t.product_id)
      byOrder.set(t.order_id, arr)
    }
    if (!byOrder.size) return
    try {
      await ElMessageBox.confirm(`確定要停貨「${row.group_label}」相關的 ${byOrder.size} 張訂單嗎？`, '確認停貨', { type: 'warning' })
    } catch {
      return // 使用者取消
    }
    try {
      let failCount = 0
      for (const [orderId, productIds] of byOrder) {
        try {
          await stopOrderItems(orderId, productIds)
        } catch {
          failCount++
        }
      }
      if (failCount) {
        ElMessage.warning(`${byOrder.size - failCount} 張成功，${failCount} 張失敗`)
      } else {
        ElMessage.success('停貨成功')
      }
      fetchData()
    } catch {
      // confirm cancelled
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
function customerNameOf(id) {
  const c = customers.value.find((x) => x.id === id)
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
  const posCols = positionColumns.value
  const isDetail = activeTab.value === 'detail'
  const isCustomerMode = groupBy.value === 'customer'

  // === 標題 + 搜尋條件區塊產生器(summary / detail 共用) ===
  const buildPreSection = (totalCols) => {
    const padTo = (arr) => {
      const a = arr.slice(0, totalCols)
      while (a.length < totalCols) a.push('')
      return a
    }
    const viewLabel = isDetail ? '訂貨未交明細' : '訂貨未交總計'
    const groupLabel = isCustomerMode ? '依客戶' : '依型號'
    const titleRow1 = '佳立特有限公司'
    const titleRow2 = `${viewLabel}(${groupLabel})`
    const todayStr = dayjs().format('YYYYMMDD')
    const titleRow3 = `製表日期:${todayStr}`

    // 讀「上次搜尋成功時」的 snapshot,避免改 UI 沒重搜就匯出造成條件 / 結果不一致
    const flt = lastFilters.value || snapshotFilters()
    const SEP = '    '
    const filterGroups = [
      [
        `訂貨日期:${formatYmd(flt.dateFrom) || '—'} ~ ${formatYmd(flt.dateTo) || '—'}`,
        `預交日:${formatYmd(flt.expectedFrom) || '—'} ~ ${formatYmd(flt.expectedTo) || '—'}`,
      ],
      [`型號區間:${flt.modelCodeFrom || '—'} ~ ${flt.modelCodeTo || '—'}`],
      [`客戶:${flt.customerIds.length ? flt.customerIds.map(customerNameOf).filter(Boolean).join('、') : '全部'}`],
    ]
    const filterLines = filterGroups.map((g) => g.join(SEP))

    const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]

    const preMerges = preRows.map((_, r) => ({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } }))

    const center = { horizontal: 'center', vertical: 'middle' }
    const leftMiddle = { horizontal: 'left', vertical: 'middle' }
    const preRowStyles = {
      0: { font: { name: '微軟正黑體', size: 16, bold: true }, alignment: center, height: 24 },
      1: { font: { name: '微軟正黑體', size: 16, bold: true }, alignment: center, height: 24 },
      2: { font: { name: '微軟正黑體', size: 11 }, alignment: center, height: 18 },
    }
    for (let i = 0; i < filterLines.length; i++) {
      preRowStyles[3 + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: leftMiddle, height: 18 }
    }

    return { preRows, preMerges, preRowStyles, offset: preRows.length }
  }

  const sizeHeaders = posCols.map((c) => c.label || String(c.position))
  const sizeValues = (sizes) => posCols.map((c) => sizes?.[String(c.position)] || '')

  let headers = []
  let dataRows = []
  let footerRow = []
  let fileSuffix = ''

  if (!isDetail) {
    // 統計模式:多列段碼 header(對齊 inventory C411),每個 size_group_code 各佔一列、
    // 顯示該組 labels;非 size label 欄(左/右)跨 N 列 merge;凍結 N 行 + 左側識別欄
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

    const leftLabels = isCustomerMode ? ['客戶'] : ['商品型號']
    const rightLabels = ['總量', '金額', '預交日']
    const leftBlank = leftLabels.map(() => '')
    const rightBlank = rightLabels.map(() => '')

    const N = groupCodes.length
    const sumHeaderRows = groupCodes.map((code, i) =>
      i === 0
        ? [...leftLabels, code, ...padLabels(groupOptsMap.get(code)), ...rightLabels]
        : [...leftBlank, code, ...padLabels(groupOptsMap.get(code)), ...rightBlank],
    )
    const sumDataRows = rows.value.map((r) => [
      r.group_label,
      r.size_group_code || '',
      ...sizeValuesPadded(r.sizes),
      r.total_qty ?? '',
      r.total_amount ?? '',
      r.effective_date || '',
    ])
    const sumFooterRow = ['合計', '', ...sizeValuesPadded(f.sizes), f.total_qty, f.total_amount, '']

    const totalCols = leftLabels.length + 1 + maxSize + rightLabels.length
    const { preRows, preMerges, preRowStyles, offset } = buildPreSection(totalCols)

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
    const merges = [...preMerges, ...tableMerges.map((m) => ({ s: { r: m.s.r + offset, c: m.s.c }, e: { r: m.e.r + offset, c: m.e.c } }))]
    const freeze = { rows: offset + N, cols: leftLabels.length }

    const center = { horizontal: 'center', vertical: 'middle' }
    const rowStyles = { ...preRowStyles }
    for (let i = 0; i < N; i++) {
      rowStyles[offset + i] =
        i === 0
          ? { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center, height: 24 }
          : { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
    }
    for (let i = 0; i < sumDataRows.length; i++) {
      rowStyles[offset + N + i] = { font: { name: '微軟正黑體', size: 11 }, alignment: center }
    }
    rowStyles[offset + N + sumDataRows.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

    // 欄寬:左識別欄(商品型號 14 / 客戶 18 容納 "ES2490W-01" 與一般客戶名)、
    // 碼 + size 欄各 5、總量 7、金額 10、預交日 12(YYYYMMDD)
    const colWidths = [isCustomerMode ? 18 : 14, 5, ...Array(maxSize).fill(5), 7, 10, 12]

    const sumAoa = [...preRows, ...sumHeaderRows, ...sumDataRows, sumFooterRow]
    const sumFileSuffix = isCustomerMode ? '依客戶' : '依型號'
    const sumFileName = `訂貨未交統計_${sumFileSuffix}_${dayjs().format('YYYYMMDD_HHmmss')}`
    await exportExcel(sumAoa, sumFileName, { sheetName: '訂貨未交統計', merges, freeze, rowStyles, colWidths })
    return
  }

  if (isDetail) {
    // 三段式：標題列 + 訂單列 + 小計列；尺碼欄頭與畫面一致留空
    const col1Label = isCustomerMode ? '客戶' : '商品型號'
    const col2Label = isCustomerMode ? '商品型號(訂貨單號)' : '客戶(訂貨單號)'
    const blankSizeHeaders = posCols.map(() => '')
    headers = [col1Label, col2Label, '碼', ...blankSizeHeaders, '總量', '金額', '預交日']
    // header 列畫面顯示尺碼 label 而非數量,Excel 比照
    const detailSizeCols = (r) => (r._kind === 'header' ? posCols.map((c) => sizeLabelAt(r.size_group_code, c.position)) : sizeValues(r.sizes))
    dataRows = rows.value.map((r) => [
      r.group_label,
      r.sub_label,
      r.size_group_code,
      ...detailSizeCols(r),
      r.total_qty,
      r.total_amount,
      r.effective_date || '',
    ])
    footerRow = ['合計', '', '', ...sizeValues(f.sizes), f.total_qty, f.total_amount, '']
    fileSuffix = isCustomerMode ? '依客戶_明細' : '依型號_明細'
  }

  const totalCols = headers.length
  const { preRows, preMerges, preRowStyles, offset } = buildPreSection(totalCols)

  const aoa = [...preRows, headers, ...dataRows, footerRow]

  // col2 寬度依資料 auto-fit(CJK 2.2、半形 1.2,padding 2、上限 80)
  const cjkRe = /[一-鿿　-〿＀-￯]/
  const cellWidth = (s) => {
    if (s == null) return 0
    let w = 0
    for (const ch of String(s)) w += cjkRe.test(ch) ? 2.2 : 1.2
    return w
  }
  let col2Width = 22
  for (const r of rows.value) {
    const w = cellWidth(r.sub_label) + 2
    if (w > col2Width) col2Width = w
  }
  col2Width = Math.min(80, Math.ceil(col2Width))

  // 欄寬:對齊統計分頁,型號 14 / 客戶 18 容納 "ES2490W-01" 與一般客戶名;
  // col2 auto-fit「商品型號(訂貨單號)」或「客戶(訂貨單號)」組合字串。
  const colWidths = [isCustomerMode ? 18 : 14, col2Width, 5, ...posCols.map(() => 5), 7, 10, 12]

  // header / subtotal 列加粗,order 列正常
  const center = { horizontal: 'center', vertical: 'middle' }
  const rowStyles = { ...preRowStyles }
  rowStyles[offset] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }
  for (let i = 0; i < rows.value.length; i++) {
    const kind = rows.value[i]._kind
    rowStyles[offset + 1 + i] = {
      font: { name: '微軟正黑體', size: 11, bold: kind === 'header' || kind === 'subtotal' },
      alignment: center,
    }
  }
  rowStyles[offset + 1 + rows.value.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

  const merges = preMerges
  const freeze = { rows: offset + 1 }

  const fileName = `訂貨未交統計_${fileSuffix}_${dayjs().format('YYYYMMDD_HHmmss')}`
  await exportExcel(aoa, fileName, { sheetName: '訂貨未交統計', colWidths, rowStyles, merges, freeze })
}

// === 列印 ===
const PRINT_SIZE_COLS = 17

async function handlePrint() {
  // 列印維持原扁平排版；明細模式改用 flatDetailRows，避免被三段式列表干擾
  const data = {
    rows: activeTab.value === 'detail' ? flatDetailRows.value : rows.value,
    size_groups: sizeGroups.value,
    footer: footer.value,
  }
  const html = buildPrintHtml(data)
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
}

function buildPrintHtml(data) {
  const allRows = data.rows || []
  const groups = data.size_groups || []
  const ft = data.footer || { sizes: {}, total_qty: 0, total_amount: 0 }
  const isDetail = activeTab.value === 'detail'
  const isCustomerMode = groupBy.value === 'customer'
  const cols = PRINT_SIZE_COLS
  const totalColSpan = cols + 5

  // 動態列數：每多一個尺碼組 thead 就多一列、tbody 可容納列數要對應減少
  // baseline 對應 thead 約 1 列時可容納 ~46 列；扣掉每個尺碼組 + 一列欄標題
  const theadRows = groups.length + 1
  const PRINT_ROWS_NORMAL = Math.max(20, 46 - theadRows)
  const PRINT_ROWS_LAST = Math.max(18, PRINT_ROWS_NORMAL - 2)

  // --- 建立含群組標題的 displayRows ---
  // 排序規則：商品型號 natural sort，已由後端完成，此處不再重排，僅處理 group header
  let displayRows = []
  // 群組累計工具：用於在 group 結尾插入小計列
  let groupAcc = null
  function startGroup() {
    groupAcc = { sizes: {}, total_qty: 0, total_amount: 0, effective_date: '' }
  }
  function accGroup(row) {
    if (!groupAcc) return
    for (const [k, v] of Object.entries(row.sizes || {})) {
      groupAcc.sizes[k] = (groupAcc.sizes[k] || 0) + v
    }
    groupAcc.total_qty += row.total_qty || 0
    groupAcc.total_amount += row.total_amount || 0
    const d = row.effective_date || ''
    if (d && (!groupAcc.effective_date || d < groupAcc.effective_date)) {
      groupAcc.effective_date = d
    }
  }
  function flushGroup() {
    if (!groupAcc) return
    displayRows.push({
      _isSubtotal: true,
      sizes: groupAcc.sizes,
      total_qty: groupAcc.total_qty,
      total_amount: groupAcc.total_amount,
      effective_date: groupAcc.effective_date,
    })
    groupAcc = null
  }
  if (isDetail && isCustomerMode) {
    // 依客戶 + 明細：穩定排序把同客戶連在一起（客戶內維持後端順序）
    const sorted = [...allRows].sort((a, b) => (a.customer_code || '').localeCompare(b.customer_code || ''))
    let lastCust = null
    for (const row of sorted) {
      const custKey = `${row.customer_code || ''} ${row.customer_name || ''}`
      if (custKey !== lastCust) {
        flushGroup()
        displayRows.push({ _isGroupHeader: true, _level: 1, label: custKey })
        startGroup()
        lastCust = custKey
      }
      displayRows.push(row)
      accGroup(row)
    }
    flushGroup()
  } else if (isDetail && !isCustomerMode) {
    // 依型號 + 明細：沿用後端順序，model 為 group header
    let lastModel = null
    for (const row of allRows) {
      if (row.group_label !== lastModel) {
        flushGroup()
        displayRows.push({ _isGroupHeader: true, _level: 1, label: row.group_label })
        startGroup()
        lastModel = row.group_label
      }
      displayRows.push(row)
      accGroup(row)
    }
    flushGroup()
  } else {
    // 統計模式：沿用後端/computed 順序，無 group header
    displayRows = [...allRows]
  }

  // --- 分頁（群組感知：整組裝不下就提早換頁，避免標題列被孤立）---
  // 先把資料切成 blocks：明細模式以 group header 為起點到下一個 group header 前；統計模式每列一個 block
  const blocks = []
  {
    let i = 0
    while (i < displayRows.length) {
      if (displayRows[i]._isGroupHeader) {
        let j = i + 1
        while (j < displayRows.length && !displayRows[j]._isGroupHeader) j++
        blocks.push(displayRows.slice(i, j))
        i = j
      } else {
        blocks.push([displayRows[i]])
        i++
      }
    }
  }

  const pages = []
  let currentPage = []
  for (let bi = 0; bi < blocks.length; bi++) {
    const block = blocks[bi]
    const isFinalBlock = bi === blocks.length - 1
    // 最後一頁要扣掉 footer 列空間
    const capacity = isFinalBlock ? PRINT_ROWS_LAST : PRINT_ROWS_NORMAL
    // 整組裝不下且不超過一頁 → 提早換頁
    if (currentPage.length > 0 && block.length <= PRINT_ROWS_NORMAL && currentPage.length + block.length > capacity) {
      pages.push(currentPage)
      currentPage = []
    }
    // 塞入 block；超過一頁的單組仍允許硬切
    for (let k = 0; k < block.length; k++) {
      const isLastRowOverall = isFinalBlock && k === block.length - 1
      const cap = isLastRowOverall ? PRINT_ROWS_LAST : PRINT_ROWS_NORMAL
      if (currentPage.length >= cap) {
        pages.push(currentPage)
        currentPage = []
      }
      currentPage.push(block[k])
    }
  }
  if (currentPage.length > 0) pages.push(currentPage)
  if (!pages.length) pages.push([])
  const totalPages = pages.length

  // --- 篩選值顯示（未選留空白）---
  const custList = customers.value || []
  const customerText = filterCustomerIds.value.length
    ? filterCustomerIds.value
        .map((id) => {
          const c = custList.find((c) => c.id === id)
          return c ? `${c.code}` : id
        })
        .join(',')
    : ''
  const modelText = filterModelCodeFrom.value || filterModelCodeTo.value ? `${filterModelCodeFrom.value || ''}~${filterModelCodeTo.value || ''}` : ''
  const dateRangeText = filterDateFrom.value || filterDateTo.value ? `${filterDateFrom.value || ''}~${filterDateTo.value || ''}` : ''
  const expectedText = filterExpectedFrom.value || filterExpectedTo.value ? `${filterExpectedFrom.value || ''}~${filterExpectedTo.value || ''}` : ''

  // 標題：統計 vs 明細、依型號 vs 依客戶
  const titleText = isDetail
    ? isCustomerMode
      ? '客戶訂貨未交明細查詢(依客戶)'
      : '客戶訂貨未交明細查詢(依型號)'
    : isCustomerMode
      ? '客戶訂貨未交查詢(依客戶)'
      : '客戶訂貨未交查詢(依型號)'

  // 第一欄標題
  const firstColLabel = isDetail ? (isCustomerMode ? '客戶&商品型號' : '商品型號') : isCustomerMode ? '客戶' : '商品型號'

  function headerHtml(pageNum) {
    return `
      <div class="title">
        <div class="company">佳立特有限公司</div>
        <div class="doc-type">${titleText}</div>
      </div>
      <div class="header-grid">
        <div>客戶區間: <b>${customerText}</b></div>
        <div>商品型號: <b>${modelText}</b></div>
        <div style="grid-column:span 2">日期區間: <b>${dateRangeText}</b></div>
        <div>預交日期: <b>${expectedText}</b></div>
        <div></div>
        <div></div>
        <div>製表日期: <b>${today()}</b></div>
        <div></div>
        <div></div>
        <div style="text-align:right">頁次:<b>${pageNum}</b></div>
      </div>`
  }

  function theadHtml() {
    let html = '<thead>'
    for (const sg of groups) {
      html += '<tr>'
      html += '<td class="c-sg-label"></td>'
      html += `<td class="c-code">${sg.code}</td>`
      for (let i = 0; i < PRINT_SIZE_COLS; i++) {
        const opt = sg.options?.[i]
        html += `<td class="c-sz">${opt?.label || ''}</td>`
      }
      html += '<td class="c-subtotal"></td><td class="c-total"></td><td class="c-exp"></td>'
      html += '</tr>'
    }
    html += '<tr class="col-header">'
    html += `<th class="c-model">${firstColLabel}</th>`
    html += '<th class="c-code">段</th>'
    for (let i = 1; i <= cols; i++) {
      html += '<th class="c-sz"></th>'
    }
    html += '<th class="c-subtotal">小計</th>'
    html += '<th class="c-total">合計</th>'
    html += '<th class="c-exp">預交日</th>'
    html += '</tr>'
    html += '</thead>'
    return html
  }

  function dataRowHtml(row) {
    // 明細 + 依客戶：顯示 型號
    // 明細 + 依型號：顯示 sub_label（客戶+單號）
    // 統計：顯示 group_label
    let label
    if (isDetail && isCustomerMode) {
      label = row.group_label || ''
    } else if (isDetail && !isCustomerMode) {
      label = row.sub_label || ''
    } else {
      label = row.group_label || ''
    }
    let html = '<tr>'
    html += `<td class="c-model">${label}</td>`
    html += `<td class="c-code">${row.size_group_code || ''}</td>`
    for (let i = 1; i <= cols; i++) {
      html += `<td class="c-sz">${row.sizes[String(i)] || ''}</td>`
    }
    html += `<td class="c-subtotal">${row.total_qty || ''}</td>`
    html += `<td class="c-total">${row.total_amount ? row.total_amount.toLocaleString() : ''}</td>`
    html += `<td class="c-exp">${row.effective_date || ''}</td>`
    html += '</tr>'
    return html
  }

  function groupHeaderHtml(label, level) {
    const cls = level === 1 ? 'group-header-1' : 'group-header-2'
    return `<tr class="${cls}"><td colspan="${totalColSpan}">${label}</td></tr>`
  }

  function subtotalRowHtml(row) {
    let html = '<tr class="subtotal-row">'
    html += '<td class="c-model">小計</td>'
    html += '<td class="c-code"></td>'
    for (let i = 1; i <= cols; i++) {
      html += `<td class="c-sz">${row.sizes[String(i)] || ''}</td>`
    }
    html += `<td class="c-subtotal">${row.total_qty || ''}</td>`
    html += `<td class="c-total">${row.total_amount ? row.total_amount.toLocaleString() : ''}</td>`
    html += `<td class="c-exp">${row.effective_date || ''}</td>`
    html += '</tr>'
    return html
  }

  function footerRowHtml() {
    let html = '<tr class="footer-row">'
    html += '<td class="c-model">合計</td>'
    html += '<td class="c-code"></td>'
    for (let i = 1; i <= cols; i++) {
      html += `<td class="c-sz">${ft.sizes[String(i)] || ''}</td>`
    }
    html += `<td class="c-subtotal">${ft.total_qty || ''}</td>`
    html += `<td class="c-total">${ft.total_amount ? ft.total_amount.toLocaleString() : ''}</td>`
    html += '<td class="c-exp"></td>'
    html += '</tr>'
    return html
  }

  // --- 組裝頁面 ---
  let pagesHtml = ''
  for (let p = 0; p < totalPages; p++) {
    const pageItems = pages[p]
    const isLastPage = p === totalPages - 1

    pagesHtml += '<div class="page">'
    pagesHtml += headerHtml(p + 1)
    pagesHtml += `<div class="data-table-wrap"><table class="data-table">${theadHtml()}<tbody>`

    for (const item of pageItems) {
      if (item._isGroupHeader) {
        pagesHtml += groupHeaderHtml(item.label, item._level)
      } else if (item._isSubtotal) {
        pagesHtml += subtotalRowHtml(item)
      } else {
        pagesHtml += dataRowHtml(item)
      }
    }

    if (isLastPage) {
      pagesHtml += footerRowHtml()
    }

    pagesHtml += '</tbody></table></div>'
    pagesHtml += '</div>'
  }

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; padding: 0; color: #333; font-size: 11px; }

    .page {
      page-break-after: always; padding: 10mm 8mm;
    }
    .page:last-child { page-break-after: avoid; }

    /* 標題 */
    .title { text-align: center; margin-bottom: 6px; }
    .company { font-size: 18px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 14px; font-weight: 600; margin-top: 2px; }

    /* 表頭資訊 */
    .header-grid {
      display: grid; grid-template-columns: 1fr 1fr 1fr 1fr;
      font-size: 11px; padding-bottom: 3px; margin-bottom: 6px;
      border-bottom: 1px solid #333;
    }
    .header-grid > div { padding: 1px 2px; white-space: nowrap; overflow: hidden; }

    /* 資料表格 */
    .data-table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 10px; }
    .data-table th, .data-table td { border: 1px solid #555; padding: 2px 3px; text-align: center; line-height: 1.3; overflow: hidden; }
    .data-table th { background: #eee; font-weight: 600; white-space: nowrap; }
    .data-table thead { display: table-header-group; }

    .c-model { text-align: left !important; width: 130px; white-space: nowrap; }
    .c-sg-label { text-align: left !important; width: 130px; }
    .c-code { width: 18px; }
    .c-sz { width: 24px; font-size: 9px; }
    .c-subtotal { text-align: right !important; white-space: nowrap; width: 32px; padding-right: 4px !important; }
    .c-total { text-align: right !important; white-space: nowrap; width: 46px; padding-right: 4px !important; }
    .c-exp { white-space: nowrap; width: 60px; font-size: 9px; }

    .group-header-1 td { text-align: left !important; font-weight: 700; border-left: none; border-right: none; padding: 3px 3px; font-size: 10px; }
    .group-header-2 td { text-align: left !important; font-weight: 600; border-left: none; border-right: none; padding: 2px 3px 2px 12px; font-size: 10px; }

    .subtotal-row { font-weight: 600; background: #f5f5f5; }
    .subtotal-row td { border-top: 1px solid #888; }
    .subtotal-row .c-model { text-align: right !important; padding-right: 6px !important; }

    .footer-row { font-weight: 700; }
    .footer-row td { border-top: 2px solid #333; }
  </style></head><body>${pagesHtml}</body></html>`
}
</script>

<template>
  <div class="page-outstanding">
    <div class="page-head">
      <h2 class="page-title">訂貨未交統計</h2>
      <el-button type="primary" plain class="filter-toggle" @click="showFilter = !showFilter">
        <el-icon class="el-icon--left">
          <ArrowUp v-if="showFilter" />
          <ArrowDown v-else />
        </el-icon>
        {{ showFilter ? '收合搜尋' : '展開搜尋' }}
      </el-button>
    </div>

    <!-- 搜尋區 -->
    <transition name="filter-collapse">
    <el-card v-show="showFilter" shadow="never" class="filter-card">
      <el-row :gutter="16" class="filter-row">
        <el-col :span="8">
          <div class="filter-label">客戶</div>
          <el-select
            v-model="filterCustomerIds"
            placeholder="全部"
            clearable
            filterable
            multiple
            collapse-tags
            collapse-tags-tooltip
            :disabled="loading"
            class="w-full"
            v-bind="customersBind"
          >
            <el-option v-for="c in customers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
          </el-select>
        </el-col>
        <el-col :span="8">
          <div class="filter-label">型號</div>
          <div class="date-range">
            <el-input v-model="filterModelCodeFrom" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            <span class="range-sep">~</span>
            <el-input v-model="filterModelCodeTo" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-label">訂貨日期區間</div>
          <div class="date-range">
            <el-input v-model="filterDateFrom" placeholder="起始 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            <span class="range-sep">~</span>
            <el-input v-model="filterDateTo" placeholder="結束 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
          </div>
        </el-col>
      </el-row>
      <el-row :gutter="16" class="filter-row">
        <el-col :span="8">
          <div class="filter-label">預交日期區間</div>
          <div class="date-range">
            <el-input v-model="filterExpectedFrom" placeholder="起始 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
            <span class="range-sep">~</span>
            <el-input v-model="filterExpectedTo" placeholder="結束 YYYYMMDD" clearable :disabled="loading" @keydown.enter.prevent="fetchData" />
          </div>
        </el-col>
        <el-col :span="10">
          <div class="filter-label">&nbsp;</div>
          <el-button type="primary" :loading="loading" @click="fetchData">搜尋</el-button>
          <el-button :disabled="loading" @click="resetSearch">清除</el-button>
          <el-button type="success" :disabled="loading || !rows.length" @click="handleExport">匯出 Excel</el-button>
        </el-col>
        <el-col :span="6">
          <div class="filter-label">&nbsp;</div>
          <el-button type="warning" :disabled="loading || selectedRowIdx === null" @click="handleStop">{{ stopBtnLabel }}</el-button>
        </el-col>
      </el-row>
    </el-card>
    </transition>

    <!-- 分組統計 -->
    <div class="group-bar">
      <el-radio-group v-model="groupBy">
        <el-radio value="model">依型號</el-radio>
        <el-radio value="customer">依客戶</el-radio>
      </el-radio-group>
      <el-button type="warning" :disabled="!rows.length" @click="handlePrint">列印</el-button>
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
      :class="{ 'table-wrap--loading': loading && !rows.length, 'table-wrap--expanded': !showFilter }"
    >
      <table v-if="rows.length" class="os-table">
        <thead>
          <tr>
            <th class="col-group">{{ groupBy === 'customer' ? '客戶' : '商品型號' }}</th>
            <th v-if="activeTab === 'detail'" class="col-sub">{{ groupBy === 'customer' ? '商品型號(訂貨單號)' : '客戶(訂貨單號)' }}</th>
            <th class="col-code">碼</th>
            <th v-for="col in positionColumns" :key="col.position" class="col-size">{{ activeTab === 'detail' ? '' : col.label }}</th>
            <th class="col-qty">總量</th>
            <th class="col-amt">金額</th>
            <th class="col-exp">預交日</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, idx) in rows"
            :key="idx"
            :class="{
              'row-selected': selectedRowIdx === idx,
              'row-detail-header': activeTab === 'detail' && row._kind === 'header',
              'row-detail-subtotal': activeTab === 'detail' && row._kind === 'subtotal',
            }"
            @click="selectRow(idx)"
          >
            <td class="col-group">{{ row.group_label }}</td>
            <td v-if="activeTab === 'detail'" class="col-sub">{{ row.sub_label }}</td>
            <td class="col-code">{{ row.size_group_code }}</td>
            <td v-for="col in positionColumns" :key="col.position" class="col-size">
              {{ activeTab === 'detail' && row._kind === 'header' ? sizeLabelAt(row.size_group_code, col.position) : row.sizes[String(col.position)] || '' }}
            </td>
            <td class="col-qty">{{ row.total_qty }}</td>
            <td class="col-amt">{{ row.total_amount }}</td>
            <td class="col-exp">{{ row.effective_date || '' }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="footer-row">
            <td class="col-group">合計</td>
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
  max-width: 100%;
}

.page-head {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 16px;

  // 全域 .page-title 自帶 margin-bottom:16px,會讓 flex 置中時標題與按鈕沒對齊,
  // 故把底距移到 .page-head 上,標題本身 margin 歸零。
  .page-title {
    margin: 0;
  }
}

// 搜尋 card 收合動畫
.filter-collapse-enter-active,
.filter-collapse-leave-active {
  overflow: hidden;
  transition: max-height 0.25s ease, opacity 0.25s ease;
}
.filter-collapse-enter-from,
.filter-collapse-leave-to {
  max-height: 0;
  opacity: 0;
}
.filter-collapse-enter-to,
.filter-collapse-leave-from {
  max-height: 600px;
  opacity: 1;
}

.filter-card {
  margin-bottom: 16px;

  .filter-row {
    margin-bottom: 12px;
    &:last-child {
      margin-bottom: 0;
    }
  }

  .date-range {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .range-sep {
    color: #999;
  }
}

.w-full {
  width: 100%;
}

.group-bar {
  margin-bottom: 12px;
  display: flex;
  align-items: center;
  gap: 16px;
}

.outstanding-tabs {
  margin-bottom: 0;
}

.table-wrap {
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  overflow: auto;
  max-height: calc(100vh - 380px);
  transition: max-height 0.25s ease;

  // 收合搜尋 card 後,回收其佔用的垂直空間,讓 table 可見行數變多
  &--expanded {
    max-height: calc(100vh - 200px);
  }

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
    padding: 8px 10px;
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

  .col-sub {
    text-align: left;
    min-width: 200px;
  }

  .col-code {
    min-width: 40px;
    text-align: center;
  }

  .col-size {
    min-width: 40px;
    text-align: center;
  }

  .col-qty {
    min-width: 60px;
    font-weight: 600;
    text-align: center;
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

  // 三段式:全部白底,只用字粗 + 邊框區分 header/subtotal,藍色獨享給 .row-selected
  tbody tr.row-detail-header {
    font-weight: 600;
  }

  tbody tr.row-detail-subtotal {
    cursor: default;
    font-weight: 600;
    &:hover {
      background: transparent;
    }
    td {
      border-top: 1px solid #ddd;
    }
  }
}
</style>
