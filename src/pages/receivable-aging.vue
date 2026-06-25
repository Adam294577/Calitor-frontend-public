<script setup>
import axios from 'axios'
import dayjs from 'dayjs'
import { getReceivableAging } from '@/api/receivable'
import { calcCloseMonth } from '@/utils/closeMonth'
import { useExcelExport } from '@/hooks/useExcelExport'

const exportExcel = useExcelExport()

const today = new Date()
const todayStr = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`

// 基礎月份由前端 env VITE_CLOSE_MONTH_DAY 決定,預設 26;統一邏輯見 @/utils/closeMonth
const filterBaseMonth = ref(calcCloseMonth(todayStr) || todayStr.slice(0, 6))

function onlyDigits(target) {
  target.value = target.value.replace(/\D/g, '')
}

const loading = ref(false)
const searched = ref(false)
const months = ref([])
const rows = ref([])
const grandTotal = ref(0)
const excludeIDs = ref([])

// 上次搜尋成功時的篩選 snapshot,匯出時用這個(避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return { baseMonth: filterBaseMonth.value }
}

const printableRows = computed(() => rows.value.filter((r) => !excludeIDs.value.includes(r.customer_id)))

function fmt(val) {
  if (val == null || val === 0) return ''
  return Math.round(Number(val)).toLocaleString('zh-TW')
}

function monthLabel(ym) {
  if (!ym || ym.length !== 6) return ''
  return `${Number(ym.slice(4, 6))}月份`
}

const columnTotals = computed(() => {
  const totals = new Array(6).fill(0)
  let other = 0
  let total = 0
  for (const r of printableRows.value) {
    for (let i = 0; i < 6; i++) totals[i] += r.month_amounts?.[i] || 0
    other += r.other_month_amount || 0
    total += r.total || 0
  }
  return { months: totals, other, total }
})

async function fetchData() {
  if (loading.value) return
  loading.value = true
  rows.value = []
  months.value = []
  grandTotal.value = 0
  excludeIDs.value = []
  try {
    const res = await getReceivableAging({ base_month: filterBaseMonth.value })
    const data = res.Data || {}
    months.value = data.months || []
    rows.value = data.rows || []
    grandTotal.value = data.grand_total || 0
    lastFilters.value = snapshotFilters()
  } catch (err) {
    if (axios.isCancel(err)) return
    ElMessage.error(err.response?.data?.Message || '載入帳齡分析失敗')
  } finally {
    loading.value = false
  }
}

function doSearch() {
  if (loading.value) return
  if (!filterBaseMonth.value || filterBaseMonth.value.length !== 6) {
    ElMessage.warning('請輸入基礎月份 (YYYYMM)')
    return
  }
  searched.value = true
  fetchData()
}

function numOrBlank(v) {
  if (v === null || v === undefined || v === '') return ''
  const n = Math.round(Number(v))
  return n ? n : ''
}

// Excel 欄寬計算:CJK / 全形字元視為 2,其餘 1
function strWidth(s) {
  let w = 0
  for (const ch of String(s || '')) {
    w += /[　-鿿＀-￯]/.test(ch) ? 2 : 1
  }
  return w
}

function formatYm(s) {
  if (!s) return ''
  const m = String(s).match(/^(\d{4})(\d{2})$/)
  if (!m) return s
  return `${m[1]}/${m[2]}`
}

async function doExport() {
  if (loading.value) return
  const exportRows = printableRows.value
  if (!exportRows.length) {
    ElMessage.warning('沒有可匯出的資料')
    return
  }

  const headers = ['客戶編號', '客戶簡稱', ...months.value.map((m) => monthLabel(m)), '其它月份', '總計應收款']

  const exportColumnTotals = new Array(6).fill(0)
  let exportOtherTotal = 0
  let exportGrandTotal = 0
  for (const r of exportRows) {
    for (let i = 0; i < 6; i++) exportColumnTotals[i] += r.month_amounts?.[i] || 0
    exportOtherTotal += r.other_month_amount || 0
    exportGrandTotal += r.total || 0
  }

  const dataRows = exportRows.map((r) => [
    r.customer_code || '',
    r.customer_name || '',
    ...r.month_amounts.map(numOrBlank),
    numOrBlank(r.other_month_amount),
    numOrBlank(r.total),
  ])

  const footerRow = ['合計', '', ...exportColumnTotals.map(numOrBlank), numOrBlank(exportOtherTotal), numOrBlank(exportGrandTotal)]

  // === 標題 + 搜尋條件區塊 ===
  const totalCols = headers.length
  const padTo = (arr) => {
    const a = arr.slice(0, totalCols)
    while (a.length < totalCols) a.push('')
    return a
  }
  const titleRow1 = '佳立特有限公司'
  const titleRow2 = '應收帳齡分析表'
  const titleRow3 = `製表日期:${todayStr}`

  // 「排除客戶」是介面列印用的篩選,匯出條件區不顯示
  // 讀 snapshot 而非 live ref,避免改 UI 沒重搜就匯出造成不一致
  const flt = lastFilters.value || snapshotFilters()
  const filterLines = [`基礎月份:${formatYm(flt.baseMonth) || flt.baseMonth || '—'}`]

  const preRows = [padTo([titleRow1]), padTo([titleRow2]), padTo([titleRow3]), ...filterLines.map((s) => padTo([s]))]
  const offset = preRows.length

  const aoa = [...preRows, headers, ...dataRows, footerRow]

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
  rowStyles[dataStart + dataRows.length] = { font: { name: '微軟正黑體', size: 11, bold: true }, alignment: center }

  // 欄寬:依實際資料動態算客戶編號/簡稱寬度(下限要能容納 10 個中文字),其餘金額欄固定
  const codeWidth = Math.max(strWidth('客戶編號'), ...exportRows.map((r) => strWidth(r.customer_code))) + 2
  const nameWidth = Math.max(22, strWidth('客戶簡稱'), ...exportRows.map((r) => strWidth(r.customer_name))) + 2
  const amtWidth = 13
  const colWidths = [codeWidth, nameWidth, ...new Array(months.value.length).fill(amtWidth), amtWidth, amtWidth]

  const freeze = { rows: offset + 1 }
  const fileName = `應收帳齡分析表_${filterBaseMonth.value}_${dayjs().format('YYYYMMDD_HHmmss')}`
  await exportExcel(aoa, fileName, { sheetName: '應收帳齡分析表', colWidths, merges, rowStyles, freeze })
}

function doPrint() {
  if (loading.value) return
  if (!printableRows.value.length) {
    ElMessage.warning('無資料可列印')
    return
  }
  const html = buildPrintHtml()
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

// A4 直式 + 較大字體下能塞下的列數;最後一頁要多放合計列,故扣 1
const PRINT_ROWS_NORMAL = 32
const PRINT_ROWS_LAST = 31

function buildPrintHtml() {
  const printRows = printableRows.value

  // 分頁:剩餘能塞進最後一頁就直接收尾,否則塞滿一般頁
  const pageRows = []
  let offset = 0
  while (offset < printRows.length) {
    const remaining = printRows.length - offset
    if (remaining <= PRINT_ROWS_LAST) {
      pageRows.push(printRows.slice(offset))
      offset = printRows.length
    } else {
      pageRows.push(printRows.slice(offset, offset + PRINT_ROWS_NORMAL))
      offset += PRINT_ROWS_NORMAL
    }
  }
  if (!pageRows.length) pageRows.push([])
  const totalPages = pageRows.length

  const printColumnTotals = new Array(6).fill(0)
  let printOtherTotal = 0
  let printGrandTotal = 0
  for (const r of printRows) {
    for (let i = 0; i < 6; i++) printColumnTotals[i] += r.month_amounts?.[i] || 0
    printOtherTotal += r.other_month_amount || 0
    printGrandTotal += r.total || 0
  }

  const theadHtml = `
    <tr>
      <th class="c-code">客戶編號</th>
      <th class="c-name">客戶簡稱</th>
      ${months.value.map((m) => `<th class="c-amt">${monthLabel(m)}</th>`).join('')}
      <th class="c-amt">其它月份</th>
      <th class="c-amt">總計應收款</th>
    </tr>`

  function rowHtml(r) {
    const cells = r.month_amounts.map((v) => `<td class="c-amt">${fmt(v)}</td>`).join('')
    return `<tr>
      <td class="c-code">${r.customer_code || ''}</td>
      <td class="c-name">${r.customer_name || ''}</td>
      ${cells}
      <td class="c-amt">${fmt(r.other_month_amount)}</td>
      <td class="c-amt">${fmt(r.total)}</td>
    </tr>`
  }

  function totalRowHtml() {
    const cells = printColumnTotals.map((v) => `<td class="c-amt">${fmt(v)}</td>`).join('')
    return `<tr class="total-row">
      <td class="c-code">合計</td>
      <td class="c-name"></td>
      ${cells}
      <td class="c-amt">${fmt(printOtherTotal)}</td>
      <td class="c-amt">${fmt(printGrandTotal)}</td>
    </tr>`
  }

  let pagesHtml = ''
  pageRows.forEach((pr, idx) => {
    const isLast = idx === totalPages - 1
    pagesHtml += `
      <div class="page">
        <div class="title">
          <div class="company">佳立特有限公司</div>
          <div class="doc-type">應收帳齡分析表</div>
        </div>
        <div class="header-grid">
          <div>製表日期: <b>${todayStr}</b></div>
          <div style="text-align:center">基礎月份: <b>${filterBaseMonth.value}</b></div>
          <div style="text-align:right">頁次: <b>${idx + 1}/${totalPages}</b></div>
        </div>
        <table class="data-table">
          <thead>${theadHtml}</thead>
          <tbody>
            ${pr.map(rowHtml).join('')}
            ${isLast ? totalRowHtml() : ''}
          </tbody>
        </table>
      </div>`
  })

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>應收帳齡分析表</title><style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; padding: 0; color: #333; font-size: 16px; }

    .page {
      page-break-after: always; break-after: page;
      padding: 10mm 8mm;
    }
    .page:last-child { page-break-after: avoid; break-after: avoid; }

    .title { text-align: center; margin-bottom: 10px; }
    .company { font-size: 25px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 20px; font-weight: 600; margin-top: 4px; }

    .header-grid {
      display: grid; grid-template-columns: 1fr 1fr 1fr;
      font-size: 16px; padding-bottom: 12px; margin-bottom: 16px;
      border-bottom: 1px solid #333;
    }
    .header-grid > div { padding: 4px 2px; white-space: nowrap; overflow: hidden; }

    .data-table { width: 100%; border-collapse: collapse; font-size: 13px; table-layout: fixed; }
    .data-table th,
    .data-table td {
      border: 1px solid #555;
      padding: 4px 3px;
      line-height: 1.3;
      overflow: hidden;
    }
    .data-table th { background: #eee; font-weight: 600; white-space: nowrap; text-align: center; font-size: 13px; }
    .data-table thead { display: table-header-group; }

    .c-code, th.c-code { width: 56px; text-align: left; }
    .c-name, th.c-name { width: 110px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .c-amt, th.c-amt { text-align: right; white-space: nowrap; }
    th.c-amt { font-size: 12px; }

    .total-row td { background: #eee; font-weight: 700; }
  </style></head><body>${pagesHtml}</body></html>`
}
</script>

<template>
  <div class="page-receivable-aging">
    <h2 class="page-title">應收帳齡分析表</h2>

    <el-card shadow="never" class="filter-card" @keydown.enter="doSearch">
      <el-row :gutter="16" class="filter-row">
        <el-col :span="5">
          <div class="filter-label">基礎月份</div>
          <el-input v-model="filterBaseMonth" placeholder="YYYYMM" maxlength="6" clearable @input="onlyDigits(filterBaseMonth)" />
        </el-col>
        <el-col :span="11">
          <div class="filter-label">排除客戶</div>
          <el-select
            v-model="excludeIDs"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :disabled="!rows.length"
            placeholder="選擇不列印的客戶"
            style="width: 100%"
          >
            <el-option v-for="r in rows" :key="r.customer_id" :value="r.customer_id" :label="`${r.customer_code} ${r.customer_name}`" />
          </el-select>
        </el-col>
        <el-col :span="8" class="filter-actions">
          <div class="filter-label">&nbsp;</div>
          <div class="actions-row">
            <el-button type="success" :disabled="loading || !printableRows.length" @click="doExport">匯出 Excel</el-button>
            <el-button type="warning" :disabled="loading || !printableRows.length" @click="doPrint">列印</el-button>
            <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
          </div>
        </el-col>
      </el-row>
    </el-card>

    <div v-loading="loading" element-loading-text="搜尋中…" class="table-wrap" :class="{ 'table-wrap--loading': loading && !rows.length }">
      <table v-if="printableRows.length" class="ar-table">
        <thead>
          <tr>
            <th class="col-code">客戶編號</th>
            <th class="col-name">客戶簡稱</th>
            <th v-for="m in months" :key="m" class="col-amt">{{ monthLabel(m) }}</th>
            <th class="col-amt">其它月份</th>
            <th class="col-amt">總計應收款</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in printableRows" :key="row.customer_id">
            <td class="col-code">{{ row.customer_code }}</td>
            <td class="col-name">{{ row.customer_name }}</td>
            <td v-for="(amt, idx) in row.month_amounts" :key="idx" class="col-amt">{{ fmt(amt) }}</td>
            <td class="col-amt">{{ fmt(row.other_month_amount) }}</td>
            <td class="col-amt highlight">{{ fmt(row.total) }}</td>
          </tr>
          <tr class="total-row">
            <td class="col-code">合計</td>
            <td class="col-name"></td>
            <td v-for="(t, idx) in columnTotals.months" :key="idx" class="col-amt">{{ fmt(t) }}</td>
            <td class="col-amt">{{ fmt(columnTotals.other) }}</td>
            <td class="col-amt highlight">{{ fmt(columnTotals.total) }}</td>
          </tr>
        </tbody>
      </table>
      <el-empty v-else-if="!loading && searched && rows.length" description="所有客戶均已排除" />
      <el-empty v-else-if="!loading && searched" description="無應收帳齡資料" />
      <el-empty v-else-if="!loading && !searched" description="請輸入基礎月份後按搜尋" />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.page-receivable-aging {
  max-width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.filter-card {
  margin-bottom: 16px;

  .filter-row {
    margin-bottom: 0;
  }

  .filter-actions {
    .actions-row {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  }
}

.table-wrap {
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  overflow: auto;
  flex: 1;
  min-height: 0;
  margin-bottom: 16px;

  &--loading {
    min-height: 200px;
  }
}

.ar-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  white-space: nowrap;

  th,
  td {
    padding: 8px 10px;
    border-right: 1px solid #e8e8e8;
    border-bottom: 1px solid #e8e8e8;
  }

  th:first-child,
  td:first-child {
    border-left: 1px solid #e8e8e8;
  }

  thead th {
    border-top: 1px solid #e8e8e8;
  }

  th {
    background: #fafafa;
    font-weight: 600;
    position: sticky;
    top: 0;
    z-index: 2;
    text-align: center;
  }

  .col-code {
    min-width: 90px;
    text-align: center;
  }

  .col-name {
    min-width: 140px;
    text-align: left;
  }

  .col-amt {
    min-width: 90px;
    text-align: right;
  }

  .highlight {
    color: #e6a23c;
    font-weight: 600;
  }

  .total-row {
    td {
      background: #fafafa;
      font-weight: 700;
      border-top: 2px solid #999;
    }
  }
}
</style>
