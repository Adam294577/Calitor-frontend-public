<script setup>
import axios from 'axios'
import { Search } from '@element-plus/icons-vue'
import { getReceivableCustomers, getReceivables } from '@/api/receivable'
import { getShipment } from '@/api/shipment'
import { calcCloseMonth } from '@/utils/closeMonth'

// === 篩選條件 ===
const today = new Date()
const todayStr = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`

// 結帳月份預設由前端 env VITE_CLOSE_MONTH_DAY 決定,預設 26;統一邏輯見 @/utils/closeMonth
const filterDateFrom = ref('')
const filterDateTo = ref(todayStr)
const filterCloseMonthFrom = ref('')
const filterCloseMonthTo = ref(calcCloseMonth(todayStr) || todayStr.slice(0, 6))
const dealMode = ref('')

function onlyDigits(ref) {
  ref.value = ref.value.replace(/\D/g, '')
}
const displayMode = ref('all')
const printMode = ref('total') // total=總計 / detail=明細

// === 客戶側欄 ===
const customerList = ref([])
const customerListLoading = ref(false)
const selectedCustomerId = ref(null)
const customerKeyword = ref('')

const filteredCustomerList = computed(() => {
  const kw = customerKeyword.value.trim().toLowerCase()
  if (!kw) return customerList.value
  return customerList.value.filter((c) => {
    return (c.code || '').toLowerCase().includes(kw) || (c.name || '').toLowerCase().includes(kw)
  })
})

// === 資料 ===
const loading = ref(false)
const rows = ref([])
const customerInfo = ref(null)
const footer = ref({
  trade_amount_total: 0,
  tax_amount_total: 0,
  discount_amount_total: 0,
  deal_amount_total: 0,
  charge_amount_total: 0,
  allowance_amount_total: 0,
  other_deduct_total: 0,
  outstanding_total: 0,
  opening_balance: 0,
  prepaid_amount: 0,
  stat_receivable: 0,
})

// === 沖帳明細視窗 ===
const selectedRowId = ref(null)
const detailDialogVisible = ref(false)
const detailRow = ref(null)
const detailLoading = ref(false)

// 手動雙擊判斷:對桌面 mouse 與 touch tap 皆穩,不依賴瀏覽器原生 dblclick(touch 上常被吞)。
const DBLCLICK_INTERVAL_MS = 350
let lastClickAt = 0
let lastClickId = null

function onRowClick(row) {
  const now = Date.now()
  const isDouble = lastClickId === row.id && now - lastClickAt < DBLCLICK_INTERVAL_MS
  if (isDouble) {
    lastClickAt = 0
    lastClickId = null
    openDetail(row)
    return
  }
  selectedRowId.value = row.id
  lastClickAt = now
  lastClickId = row.id
}

async function openDetail(row) {
  // 先用 row 的彙總數值填 header / footer,items 區走 loading,提升感知速度
  detailRow.value = { ...row, items: [] }
  detailDialogVisible.value = true
  detailLoading.value = true
  try {
    const res = await getShipment(row.id)
    const rawItems = res.Data?.shipment?.items || []
    const items = rawItems.map((it) => ({
      model_code: it.product?.model_code || '',
      total_qty: (it.sizes || []).reduce((s, x) => s + (x.qty || 0), 0),
      ship_price: it.ship_price,
      total_amount: it.total_amount,
    }))
    detailRow.value = { ...row, items }
  } catch (err) {
    if (axios.isCancel(err)) return
    ElMessage.error(err.response?.data?.Message || '載入商品明細失敗')
  } finally {
    detailLoading.value = false
  }
}

function fmt(val) {
  if (val == null) return '0'
  return Math.round(Number(val)).toLocaleString('zh-TW')
}

function buildFilterParams() {
  const params = {}
  if (filterDateFrom.value) params.date_from = filterDateFrom.value
  if (filterDateTo.value) params.date_to = filterDateTo.value
  if (filterCloseMonthFrom.value) params.close_month_from = filterCloseMonthFrom.value
  if (filterCloseMonthTo.value) params.close_month_to = filterCloseMonthTo.value
  if (dealMode.value) params.deal_mode = dealMode.value
  if (displayMode.value !== 'all') params.display_mode = displayMode.value
  return params
}

async function fetchCustomerList() {
  if (customerListLoading.value) return
  customerListLoading.value = true
  // await 前先清空,避免 v-loading overlay 蓋在舊客戶清單上
  customerList.value = []
  try {
    const res = await getReceivableCustomers(buildFilterParams())
    const data = res.Data || {}
    customerList.value = data.rows || []
  } catch (err) {
    if (axios.isCancel(err)) return
    ElMessage.error(err.response?.data?.Message || '載入客戶清單失敗')
  } finally {
    customerListLoading.value = false
  }
}

async function fetchData() {
  if (loading.value) return
  if (!selectedCustomerId.value) return
  loading.value = true
  rows.value = []
  footer.value = {}
  selectedRowId.value = null
  try {
    const params = buildFilterParams()
    params.customer_id = selectedCustomerId.value

    const res = await getReceivables(params)
    const data = res.Data || {}
    rows.value = data.rows || []
    footer.value = data.footer || {}
    customerInfo.value = data.customer || null
  } catch (err) {
    if (axios.isCancel(err)) return
    customerInfo.value = null
    ElMessage.error(err.response?.data?.Message || '載入應收帳款失敗')
  } finally {
    loading.value = false
  }
}

const searched = ref(false)

async function doSearch() {
  if (loading.value || customerListLoading.value) return
  searched.value = true
  selectedCustomerId.value = null
  rows.value = []
  footer.value = {}
  customerInfo.value = null
  await fetchCustomerList()
  const first = filteredCustomerList.value[0]
  if (first) {
    selectedCustomerId.value = first.id
    await fetchData()
  }
}

function onSelectCustomer(id) {
  if (selectedCustomerId.value === id) return
  selectedCustomerId.value = id
  searched.value = true
  fetchData()
}

// === 批次列印 ===
const printDialogVisible = ref(false)
const printSelectedIds = ref([])
const batchPrintLoading = ref(false)

const printAllChecked = computed({
  get: () => customerList.value.length > 0 && printSelectedIds.value.length === customerList.value.length,
  set: (val) => {
    printSelectedIds.value = val ? customerList.value.map((c) => c.id) : []
  },
})

const printIndeterminate = computed(() => printSelectedIds.value.length > 0 && printSelectedIds.value.length < customerList.value.length)

function doPrint() {
  if (loading.value || customerListLoading.value) return
  if (!customerList.value.length) {
    ElMessage.warning('無客戶資料')
    return
  }
  printSelectedIds.value = customerList.value.map((c) => c.id)
  printDialogVisible.value = true
}

async function confirmBatchPrint() {
  if (!printSelectedIds.value.length) {
    ElMessage.warning('請至少勾選一位客戶')
    return
  }
  batchPrintLoading.value = true
  try {
    const dataList = await Promise.all(
      printSelectedIds.value.map(async (cid) => {
        const params = buildFilterParams()
        params.customer_id = cid
        if (printMode.value === 'detail') params.include_items = 1
        try {
          const res = await getReceivables(params)
          return res.Data || null
        } catch (err) {
          console.error('batch print fetch fail', cid, err)
          return null
        }
      }),
    )
    const items = dataList
      .filter((d) => d && (d.rows || []).length)
      .map((d) => ({
        rows: d.rows || [],
        footer: d.footer || {},
        customer: d.customer || null,
      }))
    if (!items.length) {
      ElMessage.warning('勾選的客戶皆無資料可列印')
      return
    }
    const html = buildPrintHtml(items, printMode.value)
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
    printDialogVisible.value = false
  } finally {
    batchPrintLoading.value = false
  }
}

function fmtNum(v) {
  if (v == null || v === 0) return '0'
  return Math.round(Number(v)).toLocaleString('zh-TW')
}

function buildPrintHeader(cust, pageNum, totalPages) {
  const cm = `${filterCloseMonthFrom.value || ''}~${filterCloseMonthTo.value || ''}`
  const cd = `${filterDateFrom.value || ''}~${filterDateTo.value || ''}`
  const phone = cust?.phone1 || cust?.phone2 || ''
  const addr = cust?.shipping_address || cust?.billing_address || ''
  return `
    <div class="title">
      <div class="company">佳立特有限公司</div>
      <div class="doc-type">客戶出貨對帳單</div>
    </div>
    <div class="header-grid">
      <div style="grid-column:span 2">結帳月份: <b>${cm}</b></div>
      <div style="grid-column:span 2">結帳日期: <b>${cd}</b></div>
      <div>客戶名稱: <b>${cust?.name || ''}</b></div>
      <div style="grid-column:span 3">客戶地址: <b>${addr}</b></div>
      <div style="grid-column:span 2">聯絡電話: <b>${phone}</b></div>
      <div>製表日期: <b>${todayStr}</b></div>
      <div style="text-align:right"><b>${pageNum} / ${totalPages} 頁</b></div>
    </div>`
}

function fmtNumBlank(v) {
  if (v == null || Number(v) === 0) return ''
  return Math.round(Number(v)).toLocaleString('zh-TW')
}

function buildPrintFooter(f) {
  return `
    <div class="summary-grid">
      <div>本期交易金額: <b>${fmtNumBlank(f?.trade_amount_total)}</b></div>
      <div>本期應稅金額: <b>${fmtNumBlank(f?.tax_amount_total)}</b></div>
      <div>本期折扣金額: <b>${fmtNumBlank(f?.discount_amount_total)}</b></div>
      <div>本期應收金額: <b>${fmtNumBlank(f?.deal_amount_total)}</b></div>

      <div>本期已收金額: <b>${fmtNumBlank(f?.charge_amount_total)}</b></div>
      <div>本期折讓金額: <b>${fmtNumBlank(f?.allowance_amount_total)}</b></div>
      <div>本期其他扣款: <b>${fmtNumBlank(f?.other_deduct_total)}</b></div>
      <div>前期未收金額: <b>${fmtNumBlank(f?.opening_balance)}</b></div>

      <div>前期預收貨款: <b>${fmtNumBlank(f?.prepaid_amount)}</b></div>
      <div></div>
      <div></div>
      <div>總計應收金額: <b>${fmtNumBlank(f?.stat_receivable)}</b></div>
    </div>`
}

function buildTotalTable(printRows) {
  let html = `
    <table class="data-table">
      <thead>
        <tr>
          <th class="c-mode" style="width:8%">異動</th>
          <th class="c-date" style="width:13%">交易日期</th>
          <th class="c-no" style="width:19%">交易單號</th>
          <th class="c-num" style="width:8%">雙數</th>
          <th class="c-num" style="width:13%">交易金額</th>
          <th class="c-num" style="width:13%">應收金額</th>
          <th class="c-remark" style="width:26%">備註</th>
        </tr>
      </thead>
      <tbody>`
  for (const r of printRows) {
    html += `<tr>
      <td class="c-mode">${r.shipment_mode_label || ''}</td>
      <td class="c-date">${r.shipment_date || ''}</td>
      <td class="c-no">${r.shipment_no || ''}</td>
      <td class="c-num">${r.total_qty || 0}</td>
      <td class="c-num">${fmtNum(r.trade_amount)}</td>
      <td class="c-num">${fmtNum(r.deal_amount)}</td>
      <td class="c-remark">${r.remark || ''}</td>
    </tr>`
  }
  html += `</tbody></table>`
  return html
}

function buildDetailTable(printRows, allowSplit = false) {
  let html = `
    <table class="data-table">
      <thead>
        <tr>
          <th class="c-no" style="width:18%">交易單號</th>
          <th class="c-model" style="width:14%">商品型號</th>
          <th class="c-num" style="width:7%">數量</th>
          <th class="c-num" style="width:9%">單價</th>
          <th class="c-num" style="width:10%">金額</th>
          <th class="c-remark" style="width:19%">備註</th>
          <th class="c-num" style="width:10%">合計數量</th>
          <th class="c-num" style="width:13%">合計金額</th>
        </tr>
      </thead>`
  // 每個 shipment 包成獨立 <tbody> + break-inside:avoid 不切半;
  // 但若整個 shipment 本身就 > 一頁(oversize),改用 allow-split 讓瀏覽器自然分頁,
  // 否則 break-inside 會把整段推到下一頁、造成 page 1 大量空白
  const tbodyClass = allowSplit ? 'shipment-group allow-split' : 'shipment-group'
  for (const r of printRows) {
    html += `<tbody class="${tbodyClass}">`
    const items = r.items || []
    if (items.length === 0) {
      html += `<tr>
        <td class="c-no">${r.shipment_no || ''}</td>
        <td colspan="5"></td>
        <td class="c-num">${r.total_qty || 0}</td>
        <td class="c-num">${fmtNum(r.deal_amount)}</td>
      </tr>`
    } else {
      items.forEach((it, idx) => {
        const isLast = idx === items.length - 1
        html += `<tr>
          <td class="c-no">${idx === 0 ? r.shipment_no || '' : ''}</td>
          <td class="c-model">${it.model_code || ''}</td>
          <td class="c-num">${it.total_qty || 0}</td>
          <td class="c-num">${fmtNum(it.ship_price)}</td>
          <td class="c-num">${fmtNum(it.total_amount)}</td>
          <td class="c-remark">${idx === 0 ? r.remark || '' : ''}</td>
          <td class="c-num">${isLast ? r.total_qty || 0 : ''}</td>
          <td class="c-num">${isLast ? fmtNum(r.deal_amount) : ''}</td>
        </tr>`
      })
    }
    html += `<tr class="sub-row">
      <td colspan="8">
        <span>交易金額: <b>${fmtNum(r.trade_amount)}</b></span>
        <span>折扣金額: <b>${fmtNum(r.discount_amount)}</b></span>
        <span>應付金額: <b>${fmtNum(r.deal_amount)}</b></span>
      </td>
    </tr></tbody>`
  }
  html += `</table>`
  return html
}

// 估算 A4 8mm 邊界、cust-section padding 4mm、header ≈ 180px、column thead ≈ 40px、footer ≈ 150px、
// 每列 ≈ 28px(14px 字 + padding + border) 的安全行數。實際略保守,避免 last page footer 擠不下。
const ROWS_PER_PAGE = 24

function shipmentGroupRows(r, mode) {
  return mode === 'detail' ? Math.max(1, (r.items || []).length) + 1 /* sub-row */ : 1
}

// 把同客戶的 rows 切成多頁。每個元素 { rows, isOversize }:
//   isOversize=true 表示這頁是「單一 shipment 本身就 > 一頁」,渲染時要 allow-split 讓瀏覽器自然分頁;
//   否則整個 tbody 不被切半。
function paginateShipments(rows, mode) {
  const pages = []
  let cur = []
  let curRows = 0
  const flush = () => {
    if (cur.length > 0) {
      pages.push({ rows: cur, isOversize: false })
      cur = []
      curRows = 0
    }
  }
  for (const r of rows) {
    const groupRows = shipmentGroupRows(r, mode)
    if (groupRows > ROWS_PER_PAGE) {
      // 例外:單一 shipment 超頁,自成一 section + allow-split
      flush()
      pages.push({ rows: [r], isOversize: true })
      continue
    }
    if (cur.length > 0 && curRows + groupRows > ROWS_PER_PAGE) flush()
    cur.push(r)
    curRows += groupRows
  }
  flush()
  return pages.length > 0 ? pages : [{ rows: [], isOversize: false }]
}

// 估算一個 section 大概佔幾張實體紙(用於頁碼 totalPages 計算)。
// oversize section 會跨多張紙,其他 section 都 = 1。
function estimatePhysicalPages(pageRows, mode) {
  let rowSum = 0
  for (const r of pageRows) rowSum += shipmentGroupRows(r, mode)
  return Math.max(1, Math.ceil(rowSum / ROWS_PER_PAGE))
}

function buildPrintHtml(items, mode) {
  let pagesHtml = ''
  items.forEach((it, custIdx) => {
    const isLastCust = custIdx === items.length - 1
    const pages = paginateShipments(it.rows || [], mode)
    const physPerSection = pages.map((p) => estimatePhysicalPages(p.rows, mode))
    const totalPages = physPerSection.reduce((a, b) => a + b, 0) || 1
    let pagesSoFar = 0
    pages.forEach((page, pIdx) => {
      const isLastPage = pIdx === pages.length - 1
      const isAbsoluteLast = isLastCust && isLastPage
      const currentPageNum = pagesSoFar + 1
      const body =
        mode === 'detail' ? buildDetailTable(page.rows, page.isOversize) : buildTotalTable(page.rows)
      // footer 只在每客戶最後一頁出現
      const footerHtml = isLastPage
        ? `<div class="page-footer">${buildPrintFooter(it.footer)}</div>`
        : ''
      pagesHtml += `
      <section class="cust-section${isAbsoluteLast ? ' is-last' : ''}">
        ${buildPrintHeader(it.customer, currentPageNum, totalPages)}
        <div class="data-wrap">${body}</div>
        ${footerHtml}
      </section>`
      pagesSoFar += physPerSection[pIdx]
    })
  })

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 8mm 8mm; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; padding: 0; color: #333; font-size: 16px; }

    /* 每個客戶獨立一段；下一個客戶必定換新頁，但同一客戶內容過長可自然跨多張紙 */
    .cust-section { page-break-after: always; padding: 4mm 2mm; }
    .cust-section.is-last { page-break-after: avoid; }

    .title { text-align: center; margin-bottom: 10px; }
    .company { font-size: 25px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 20px; font-weight: 600; margin-top: 4px; }

    .header-grid {
      display: grid; grid-template-columns: 1fr 1fr 1fr 1fr;
      font-size: 16px; padding-bottom: 6px; margin-bottom: 48px;
      border-bottom: 1px solid #333;
      row-gap: 3px;
    }
    .header-grid > div { padding: 2px 2px; }

    .data-table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 14px; }
    .data-table th, .data-table td { border-bottom: 1px solid #999; padding: 5px 4px; text-align: left; line-height: 1.3; word-break: break-word; overflow-wrap: break-word; }
    .data-table th { border-bottom: 1px solid #333; font-weight: 600; }
    /* 跨頁時表頭重複、列不被切半;每個 shipment 包成獨立 tbody,整段不切 */
    .data-table thead { display: table-header-group; }
    .data-table tr { page-break-inside: avoid; }
    .data-table tbody.shipment-group { page-break-inside: avoid; break-inside: avoid; }
    /* 例外:單一 shipment 本身就 > 一頁,放行讓瀏覽器自然分頁,否則 page 1 會被推空 */
    .data-table tbody.shipment-group.allow-split { page-break-inside: auto; break-inside: auto; }

    /* table-layout: fixed 下,欄寬由 <th> 的 inline style="width:X%" 決定;以下 class 僅控制對齊與 nowrap */
    .c-num { text-align: right !important; white-space: nowrap; }
    .c-remark { }

    .sub-row td { border-bottom: 1px solid #333; padding: 4px 4px; font-size: 14px; }
    .sub-row span { display: inline-block; margin-right: 24px; }

    .page-footer { margin-top: 48px; page-break-inside: avoid; }
    .summary-grid {
      display: grid; grid-template-columns: 1fr 1fr 1fr 1fr;
      font-size: 16px; font-weight: 600; row-gap: 4px; column-gap: 8px;
    }
    .summary-grid > div { white-space: nowrap; }
  </style></head><body>${pagesHtml}</body></html>`
}

onMounted(() => {
  fetchCustomerList()
})
</script>

<template>
  <div class="page-receivable-query">
    <h2 class="page-title">應收帳款查詢</h2>

    <!-- 兩欄主體：左側篩選+客戶列表 / 右側篩選+明細 -->
    <div class="query-container" @keydown.enter="doSearch">
      <!-- 左：客戶列表 -->
      <div class="side-panel" v-loading="customerListLoading">
        <div class="panel-header">
          <span>客戶列表</span>
          <span class="panel-count">{{ customerList.length }}</span>
        </div>
        <div class="customer-search">
          <el-input v-model="customerKeyword" placeholder="搜尋編號/名稱" clearable size="default">
            <template #prefix>
              <el-icon><Search /></el-icon>
            </template>
          </el-input>
        </div>
        <div class="customer-list">
          <div
            v-for="c in filteredCustomerList"
            :key="c.id"
            class="customer-item"
            :class="{ active: selectedCustomerId === c.id }"
            @click="onSelectCustomer(c.id)"
          >
            <span class="cust-code">{{ c.code }}</span>
            <span class="cust-name">{{ c.name }}</span>
          </div>
          <div v-if="!customerListLoading && !customerList.length" class="empty-hint">目前無資料</div>
          <div v-else-if="customerList.length && !filteredCustomerList.length" class="empty-hint">無符合客戶</div>
        </div>
      </div>

      <!-- 右：結帳月份/資料顯示/列印方式/按鈕 + 明細 -->
      <div class="detail-panel">
        <el-card shadow="never" class="filter-card">
          <el-row :gutter="10" class="filter-row">
            <el-col :span="9">
              <div class="filter-label">日期區間</div>
              <div class="date-range">
                <el-input v-model="filterDateFrom" placeholder="起 YYYYMMDD" clearable maxlength="8" @input="onlyDigits(filterDateFrom)" />
                <span class="range-sep">~</span>
                <el-input v-model="filterDateTo" placeholder="迄 YYYYMMDD" clearable maxlength="8" @input="onlyDigits(filterDateTo)" />
              </div>
            </el-col>
            <el-col :span="9">
              <div class="filter-label">結帳月份</div>
              <div class="date-range">
                <el-input v-model="filterCloseMonthFrom" placeholder="起 YYYYMM" clearable maxlength="6" @input="onlyDigits(filterCloseMonthFrom)" />
                <span class="range-sep">~</span>
                <el-input v-model="filterCloseMonthTo" placeholder="迄 YYYYMM" clearable maxlength="6" @input="onlyDigits(filterCloseMonthTo)" />
              </div>
            </el-col>
            <el-col :span="6" class="action-col">
              <el-button type="warning" :disabled="loading || customerListLoading || !customerList.length" @click="doPrint">列印</el-button>
              <el-button type="primary" :loading="loading || customerListLoading" @click="doSearch">搜尋</el-button>
            </el-col>
          </el-row>

          <el-row :gutter="10" class="filter-row">
            <el-col :span="8">
              <div class="filter-label">交易模式</div>
              <el-radio-group v-model="dealMode">
                <el-radio value="">全部</el-radio>
                <el-radio value="1">買斷</el-radio>
                <el-radio value="2">寄賣</el-radio>
              </el-radio-group>
            </el-col>
            <el-col :span="8">
              <div class="filter-label">資料顯示</div>
              <el-radio-group v-model="displayMode">
                <el-radio value="all">全部顯示</el-radio>
                <el-radio value="unpaid">未收顯示</el-radio>
              </el-radio-group>
            </el-col>
            <el-col :span="8">
              <div class="filter-label">列印方式</div>
              <el-radio-group v-model="printMode">
                <el-radio value="total">總計</el-radio>
                <el-radio value="detail">明細</el-radio>
              </el-radio-group>
            </el-col>
          </el-row>
        </el-card>

        <div v-loading="loading" element-loading-text="搜尋中…" class="table-wrap" :class="{ 'table-wrap--loading': loading && !rows.length }">
          <table v-if="rows.length" class="ar-table">
            <thead>
              <tr>
                <th class="col-mode">異動</th>
                <th class="col-date">結帳月份</th>
                <th class="col-date">交易日期</th>
                <th class="col-no">交易單號</th>
                <th class="col-amt">交易金額</th>
                <th class="col-amt">稅金</th>
                <th class="col-amt">折扣額</th>
                <th class="col-amt">應收金額</th>
                <th class="col-amt">折讓金額</th>
                <th class="col-amt">其他扣額</th>
                <th class="col-amt">已收金額</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.id" :class="{ active: selectedRowId === row.id }" @click="onRowClick(row)">
                <td class="col-mode">{{ row.shipment_mode_label }}</td>
                <td class="col-date">{{ row.close_month }}</td>
                <td class="col-date">{{ row.shipment_date }}</td>
                <td class="col-no">{{ row.shipment_no }}</td>
                <td class="col-amt">{{ fmt(row.trade_amount) }}</td>
                <td class="col-amt">{{ fmt(row.tax_amount) }}</td>
                <td class="col-amt">{{ fmt(row.discount_amount) }}</td>
                <td class="col-amt">{{ fmt(row.deal_amount) }}</td>
                <td class="col-amt">{{ fmt(row.allowance_amount) }}</td>
                <td class="col-amt">{{ fmt(row.other_deduct) }}</td>
                <td class="col-amt">{{ fmt(row.charge_amount) }}</td>
              </tr>
            </tbody>
          </table>
          <el-empty v-else-if="!loading && selectedCustomerId" description="無應收帳款資料" />
          <el-empty v-else-if="!loading && !selectedCustomerId" description="請從左側選擇客戶" />
        </div>

        <!-- 合計摘要 -->
        <div v-if="rows.length && selectedCustomerId" class="summary-card">
          <el-row :gutter="16">
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">交易金額</span>
                <span class="summary-value">{{ fmt(footer.trade_amount_total) }}</span>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">稅金</span>
                <span class="summary-value">{{ fmt(footer.tax_amount_total) }}</span>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">折扣額</span>
                <span class="summary-value">{{ fmt(footer.discount_amount_total) }}</span>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">應收金額</span>
                <span class="summary-value">{{ fmt(footer.deal_amount_total) }}</span>
              </div>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">已收金額</span>
                <span class="summary-value">{{ fmt(footer.charge_amount_total) }}</span>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">折讓金額</span>
                <span class="summary-value">{{ fmt(footer.allowance_amount_total) }}</span>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">其他扣額</span>
                <span class="summary-value">{{ fmt(footer.other_deduct_total) }}</span>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">未收金額</span>
                <span class="summary-value highlight">{{ fmt(footer.outstanding_total) }}</span>
              </div>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">期初帳款</span>
                <span class="summary-value">{{ fmt(footer.opening_balance) }}</span>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">預收貸款</span>
                <span class="summary-value">{{ fmt(footer.prepaid_amount) }}</span>
              </div>
            </el-col>
            <el-col :span="6" />
            <el-col :span="6">
              <div class="summary-item">
                <span class="summary-label">統計應收金額</span>
                <span class="summary-value highlight">{{ fmt(footer.stat_receivable) }}</span>
              </div>
            </el-col>
          </el-row>
        </div>
      </div>
    </div>

    <!-- 批次列印對話框 -->
    <el-dialog v-model="printDialogVisible" title="批次列印 - 選擇客戶" width="480px" :close-on-click-modal="false">
      <div class="batch-print-bar">
        <el-checkbox v-model="printAllChecked" :indeterminate="printIndeterminate">全選</el-checkbox>
        <span class="batch-count">已勾選 {{ printSelectedIds.length }} / {{ customerList.length }}</span>
      </div>
      <el-checkbox-group v-model="printSelectedIds" class="batch-print-list">
        <el-checkbox v-for="c in customerList" :key="c.id" :value="c.id" class="batch-print-item">
          <span class="batch-cust-code">{{ c.code }}</span>
          <span class="batch-cust-name">{{ c.name }}</span>
        </el-checkbox>
      </el-checkbox-group>
      <template #footer>
        <el-button @click="printDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="batchPrintLoading" :disabled="!printSelectedIds.length" @click="confirmBatchPrint">確定列印</el-button>
      </template>
    </el-dialog>

    <!-- 交易單明細視窗(雙擊列表開啟) -->
    <el-dialog v-model="detailDialogVisible" :close-on-click-modal="false" :destroy-on-close="true" width="720px" class="detail-dialog">
      <template #header>
        <span class="detail-dialog-title">
          交易單號
          <b>{{ detailRow?.shipment_no || '' }}</b>
        </span>
      </template>

      <div v-loading="detailLoading" element-loading-text="載入商品明細…" class="detail-table-wrap">
        <table v-if="detailRow" class="detail-table">
          <thead>
            <tr>
              <th class="col-model">商品型號</th>
              <th class="col-num">數量</th>
              <th class="col-num">單價</th>
              <th class="col-num">金額</th>
              <th class="col-remark">備註</th>
            </tr>
          </thead>
          <tbody>
            <template v-if="detailRow.items && detailRow.items.length">
              <tr v-for="(it, idx) in detailRow.items" :key="it.id != null ? it.id : `${idx}-${it.model_code || ''}`">
                <td class="col-model">{{ it.model_code || '' }}</td>
                <td class="col-num">{{ it.total_qty || 0 }}</td>
                <td class="col-num">{{ fmt(it.ship_price) }}</td>
                <td class="col-num">{{ fmt(it.total_amount) }}</td>
                <td class="col-remark">{{ idx === 0 ? detailRow.remark || '' : '' }}</td>
              </tr>
            </template>
            <tr v-else-if="!detailLoading" class="detail-empty-row">
              <td class="col-model" colspan="5">無商品明細</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="detailRow" class="detail-summary">
        <span
          >合計數量: <b>{{ fmt(detailRow.total_qty) }}</b></span
        >
        <span
          >交易金額: <b>{{ fmt(detailRow.trade_amount) }}</b></span
        >
        <span
          >折扣金額: <b>{{ fmt(detailRow.discount_amount) }}</b></span
        >
        <span
          >應付金額: <b>{{ fmt(detailRow.deal_amount) }}</b></span
        >
      </div>

      <template #footer>
        <el-button type="primary" @click="detailDialogVisible = false">關閉</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style lang="scss" scoped>
.page-receivable-query {
  max-width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.page-receivable-query :deep(.page-title) {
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

  .action-col {
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    gap: 6px;
    flex-wrap: nowrap;
  }

  .filter-inline-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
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
}

.query-container {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 16px;
  overflow: hidden;
}

.side-panel {
  width: 280px;
  flex-shrink: 0;
  background: #fff;
  border-radius: 8px;
  border: 1px solid #e8e8e8;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  height: 100%;
}

.detail-panel {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  font-weight: 600;
  font-size: 14px;
  color: #303133;
  border-bottom: 1px solid #ebeef5;
  background: #fafafa;
}

.panel-count {
  font-size: 12px;
  color: #909399;
  font-weight: 500;
}

.customer-search {
  padding: 8px 12px;
  border-bottom: 1px solid #f0f0f0;
}

.customer-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

.customer-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 17px;
  color: #555;
  transition: all 0.15s;

  &:hover {
    background: #f5f5f5;
    color: #333;
  }

  &.active {
    background: #6366f1;
    color: #fff;

    .cust-code {
      color: #fff;
    }
  }

  .cust-code {
    font-weight: 600;
    color: #303133;
    flex-shrink: 0;
  }

  .cust-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.empty-hint {
  color: #999;
  font-size: 15px;
  text-align: center;
  padding: 32px 0;
}

.table-wrap {
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  overflow: auto;
  flex: 1;
  min-height: 0;
  margin-bottom: 6px;

  &--loading {
    min-height: 200px;
  }
}

.ar-table {
  width: 100%;
  border-collapse: collapse;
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
  }

  tbody tr {
    cursor: pointer;
    user-select: none;
    transition: background 0.12s;

    &:hover {
      background: #f5f7fa;
    }

    &.active,
    &.active:hover {
      background: #ecf5ff;
    }
  }

  .col-mode {
    min-width: 60px;
  }

  .col-date {
    min-width: 90px;
  }

  .col-no {
    text-align: left;
    min-width: 150px;
  }

  .col-amt {
    min-width: 90px;
    text-align: right;
  }
}

.summary-card {
  flex-shrink: 0;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  padding: 8px 10px;

  .el-row {
    margin-bottom: 6px;
    &:last-child {
      margin-bottom: 0;
    }
  }
}

.summary-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 10px;
  background: #fafafa;
  border-radius: 4px;
  font-size: 17px;
}

.summary-label {
  color: #666;
  font-weight: 500;
}

.summary-value {
  font-weight: 600;
  color: #333;

  &.highlight {
    color: #e6a23c;
    font-size: 18px;
  }
}

.batch-print-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 0 12px;
  border-bottom: 1px solid #ebeef5;
  margin-bottom: 8px;

  .batch-count {
    color: #909399;
    font-size: 13px;
  }
}

.batch-print-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 420px;
  overflow-y: auto;
  padding: 8px 0;

  :deep(.batch-print-item) {
    display: flex;
    align-items: center;
    height: 40px;
    margin-right: 0;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid transparent;

    &:hover {
      background: #f5f7fa;
      border-color: #e4e7ed;
    }

    .el-checkbox__label {
      display: flex;
      align-items: baseline;
      gap: 12px;
      flex: 1;
      font-size: 14px;
    }

    .batch-cust-code {
      font-weight: 600;
      color: #303133;
      min-width: 64px;
    }

    .batch-cust-name {
      color: #555;
    }
  }
}

.detail-dialog-title {
  font-size: 18px;
  font-weight: 600;

  b {
    color: var(--el-color-primary);
    margin-left: 8px;
  }
}

.detail-table-wrap {
  min-height: 120px;
  position: relative;
}

.detail-table {
  width: 100%;
  border-collapse: collapse;

  th,
  td {
    padding: 6px 8px;
    border: 1px solid #e8e8e8;
    text-align: center;
    vertical-align: middle;
  }

  th {
    background: #fafafa;
    font-weight: 600;
  }

  .col-model {
    min-width: 140px;
    text-align: left;
    white-space: nowrap;
  }

  .col-num {
    min-width: 70px;
    text-align: right;
    white-space: nowrap;
  }

  .col-remark {
    min-width: 270px;
    width: 100%;
    text-align: left;
    word-break: break-all;
  }

  .detail-empty-row td.col-model {
    text-align: center;
    color: #999;
  }
}

.detail-summary {
  margin-top: 12px;
  padding: 8px 12px;
  background: #fafafa;
  border-radius: 4px;
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
  font-size: 17px;

  b {
    color: #303133;
    margin-left: 4px;
    font-weight: 700;
  }
}
</style>
