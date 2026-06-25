<script setup>
import {
  getGathers,
  getGather,
  createGather,
  updateGather,
  deleteGather,
  getUnclearedShipments,
  getUnclearedShipmentsExclude,
  getPrepaidCredit,
} from '@/api/gather'
import { getBanks } from '@/api/masterData'
import { today } from '@/utils/date'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useRowNavigator } from '@/hooks/useRowNavigator'
import { useAuthStore } from '@/stores/useAuthStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'

const authStore = useAuthStore()
const optionsStore = useOptionsStore()
const { customersBind, adminsBind } = useOptionsBindings()

// === 列表資料 ===
const items = ref([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(50)
const loading = ref(false)
const search = ref('')
const filterCustomerId = ref(null)
const filterDateFrom = ref('')
const filterDateTo = ref(today())
const filterCheckNo = ref('')
const filterBankAccountNo = ref('')
const filterDueDateFrom = ref('')
const filterDueDateTo = ref(today())

// === 列印 ===
const printLoading = ref(false)
const dialogPrintLoading = ref(false)

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)
const admins = computed(() => optionsStore.admins)
const banks = ref([])

// 客戶下拉:code 前綴優先,輸入 90 時 9005/9021 排在 1906/1907 前
const { displayed: displayedCustomers, filterMethod: customerFilterMethod, onVisibleChange: onCustomerVisibleChange } = useCodeQueryFilter(customers)

async function loadOptions() {
  await optionsStore.load()
  try {
    const res = await getBanks({ page_size: 100 })
    banks.value = res.Data || []
  } catch {}
}

// === 列表查詢 ===
// 一次拉全部結果 → client-side 分頁。理由:列表合計 / 列印合計都要等於「全部搜尋結果」的 sum,
// server-paged 拿不到全量。gather 單筆 payload 小,99999 上限足以涵蓋業務量。
async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    const params = { page: 1, page_size: 99999 }
    if (search.value) params.search = search.value
    if (filterCustomerId.value) params.customer_id = filterCustomerId.value
    if (filterDateFrom.value) params.date_from = filterDateFrom.value
    if (filterDateTo.value) params.date_to = filterDateTo.value
    if (filterCheckNo.value) params.check_no = filterCheckNo.value
    if (filterBankAccountNo.value) params.bank_account_no = filterBankAccountNo.value
    if (filterDueDateFrom.value) params.due_date_from = filterDueDateFrom.value
    if (filterDueDateTo.value) params.due_date_to = filterDueDateTo.value
    const res = await getGathers(params)
    items.value = res.Data || []
    total.value = items.value.length
  } catch (err) {
    items.value = []
    total.value = 0
    ElMessage.error(err.response?.data?.Message || '載入收款單失敗')
  } finally {
    loading.value = false
  }
}

// el-table 顯示用:當前頁的切片(client-side 分頁)
const displayedItems = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return items.value.slice(start, start + pageSize.value)
})

function handleSearch() {
  currentPage.value = 1
  fetchData()
}

function handlePageChange(page) {
  currentPage.value = page
}
function handleSizeChange(size) {
  pageSize.value = size
  currentPage.value = 1
}

// === 列印 ===
// 把當下表單值打包成列印用的 filter 物件(條件 / 顯示 / API 三處共用一份,確保一致)
function currentPrintFilters() {
  const cust = filterCustomerId.value ? customers.value.find((c) => c.id === filterCustomerId.value) : null
  return {
    search: search.value || '',
    customerId: filterCustomerId.value || null,
    customerLabel: cust ? `${cust.code}-${cust.name}` : '',
    dateFrom: filterDateFrom.value || '',
    dateTo: filterDateTo.value || '',
    checkNo: filterCheckNo.value || '',
    bankAccountNo: filterBankAccountNo.value || '',
    dueDateFrom: filterDueDateFrom.value || '',
    dueDateTo: filterDueDateTo.value || '',
  }
}

async function handlePrint() {
  if (printLoading.value) return
  printLoading.value = true
  try {
    // 隱含「重新搜尋」:確保列印的資料 / 列表合計 / 條件文字三者皆同步於「當下表單值」
    await fetchData()
    if (!items.value.length) {
      ElMessage.warning('目前無資料可列印')
      return
    }

    const flt = currentPrintFilters()
    const html = buildPrintHtml(items.value, flt)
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
    ElMessage.error(err.response?.data?.Message || '列印資料載入失敗')
  } finally {
    printLoading.value = false
  }
}

function buildPrintHtml(rows, flt) {
  const dash = '—'
  const dateRange = (a, b) => (a || b ? `${a || ''} ~ ${b || ''}` : dash)
  const txtOrDash = (v) => v || dash
  const custText = flt.customerLabel || '全部'
  const totalAmount = rows.reduce((s, r) => s + ((r.check_amount || 0) + (r.gather_amount || 0) + (r.prepaid_credit_used || 0)), 0)
  const makeDate = today()

  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

  const rowAmount = (r) => (r.check_amount || 0) + (r.gather_amount || 0) + (r.prepaid_credit_used || 0)
  const bodyHtml = rows
    .map(
      (r) => `
      <tr>
        <td class="c-no">${escapeHtml(r.gather_no || '')}</td>
        <td class="c-date">${escapeHtml(r.gather_date || '')}</td>
        <td class="c-code">${escapeHtml(r.customer?.code || '')}</td>
        <td class="c-name">${escapeHtml(r.customer?.short_name || r.customer?.name || '')}</td>
        <td class="c-check">${escapeHtml(r.check_no || '')}</td>
        <td class="c-date">${escapeHtml(r.check_due_date || '')}</td>
        <td class="c-amount">${fmt(rowAmount(r))}</td>
        <td class="c-bank">${escapeHtml(r.bank_account_no || '')}</td>
      </tr>`,
    )
    .join('')

  const footerRow = `
    <tr class="footer-row">
      <td colspan="6" style="text-align:right">合計 收款金額</td>
      <td class="c-amount"><b>${fmt(totalAmount)}</b></td>
      <td></td>
    </tr>`

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 8mm 8mm; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; padding: 0; color: #333; font-size: 14px; }

    .title { text-align: center; margin-bottom: 8px; }
    .company { font-size: 22px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 18px; font-weight: 600; margin-top: 4px; }

    .filter-grid {
      display: grid; grid-template-columns: 1fr 1fr 1fr 1fr;
      font-size: 14px; row-gap: 4px; column-gap: 10px;
      padding-bottom: 8px; margin-bottom: 10px;
      border-bottom: 1px solid #333;
    }
    .filter-grid > div { padding: 2px 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .data-table { width: 100%; border-collapse: collapse; font-size: 13px; table-layout: fixed; }
    .data-table th, .data-table td { border-bottom: 1px solid #999; padding: 5px 6px; text-align: left; overflow: hidden; line-height: 1.4; }
    .data-table th { border-bottom: 1px solid #333; font-weight: 600; background: #f5f5f5; white-space: nowrap; }
    /* 跨頁時表頭自動重複,且單列不被切半 */
    .data-table thead { display: table-header-group; }
    .data-table tr { page-break-inside: avoid; }

    /* 欄寬:A4 @page margin 8mm 兩側 → 可用寬約 733px,八欄合計 730px */
    .c-no { width: 100px; }
    .c-date { width: 75px; }
    .c-code { width: 80px; }
    .c-name { width: 125px; white-space: nowrap; text-overflow: ellipsis; }
    .c-check { width: 90px; }
    .c-amount { width: 90px; text-align: right !important; white-space: nowrap; }
    .c-bank { width: 95px; }

    .footer-row td { border-top: 2px solid #333; border-bottom: none; font-weight: 600; font-size: 15px; padding: 8px 6px; }
  </style></head><body>
    <div class="title">
      <div class="company">佳立特有限公司</div>
      <div class="doc-type">應收沖銷作業</div>
    </div>
    <div class="filter-grid">
      <div>收款單號: <b>${escapeHtml(txtOrDash(flt.search))}</b></div>
      <div>入票帳號: <b>${escapeHtml(txtOrDash(flt.bankAccountNo))}</b></div>
      <div>支票號碼: <b>${escapeHtml(txtOrDash(flt.checkNo))}</b></div>
      <div>客戶: <b>${escapeHtml(custText)}</b></div>
      <div style="grid-column: span 2">到期日: <b>${escapeHtml(dateRange(flt.dueDateFrom, flt.dueDateTo))}</b></div>
      <div style="grid-column: span 2">收款日期: <b>${escapeHtml(dateRange(flt.dateFrom, flt.dateTo))}</b></div>
      <div style="grid-column: span 4">製表日期: <b>${makeDate}</b></div>
    </div>
    <table class="data-table">
      <thead>
        <tr>
          <th class="c-no">收款單號</th>
          <th class="c-date">收款日期</th>
          <th class="c-code">客戶編號</th>
          <th class="c-name">客戶簡稱</th>
          <th class="c-check">支票號碼</th>
          <th class="c-date">到期日</th>
          <th class="c-amount">收款金額</th>
          <th class="c-bank">入票帳號</th>
        </tr>
      </thead>
      <tbody>${bodyHtml}${footerRow}</tbody>
    </table>
  </body></html>`
}

// === 對話框列印(單張收款單 + 沖銷明細)===
function handleDialogPrint() {
  if (dialogPrintLoading.value) return
  dialogPrintLoading.value = true
  try {
    const html = buildDialogPrintHtml()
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
  } finally {
    dialogPrintLoading.value = false
  }
}

function buildDialogPrintHtml() {
  const f = form.value
  const rows = detailRows.value
  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

  // 全紙統一顯示規則:0 或 空值 → 直接空白,不顯示「—」也不顯示「0」
  const amt = (v) => (Number(v) ? fmt(v) : '')
  const txt = (v) => (v == null || v === '' ? '' : escapeHtml(v))

  // 反查 options label;查不到時留空
  const cust = customers.value.find((c) => c.id === f.customer_id)
  const custText = cust ? `${cust.code}-${cust.name}` : ''
  const admin = admins.value.find((a) => a.id === f.gather_person_id)
  const adminText = admin ? `${admin.account} ${admin.name}` : ''
  const bank = banks.value.find((b) => b.account_no === f.bank_account_no)
  const bankText = bank ? `${bank.account_no} ${bank.name}` : f.bank_account_no || ''

  const gatherNo = items.value.find((i) => i.id === editingId.value)?.gather_no || ''
  const makeDate = today()

  const detailBody = rows
    .map(
      (r) => `
      <tr>
        <td class="dc-mode">${txt(r.shipment_mode_label)}</td>
        <td class="dc-month">${txt(r.close_month)}</td>
        <td class="dc-date">${txt(r.shipment_date)}</td>
        <td class="dc-no">${txt(r.shipment_no)}</td>
        <td class="dc-inv">${txt(r.invoice_no)}</td>
        <td class="dc-amount">${amt(r.uncleared_amount)}</td>
        <td class="dc-amount">${amt(r.discount_amount)}</td>
        <td class="dc-amount">${amt(r.other_deduct)}</td>
        <td class="dc-amount">${amt(r.write_off_amount)}</td>
        <td class="dc-remark">${txt(r.remark)}</td>
      </tr>`,
    )
    .join('')

  const footerRowHtml = `
    <tr class="footer-row">
      <td colspan="5" style="text-align:right">合計</td>
      <td class="dc-amount"><b>${amt(totalReceivable.value)}</b></td>
      <td class="dc-amount"><b>${amt(totalDetailDiscount.value)}</b></td>
      <td class="dc-amount"><b>${amt(totalDetailOther.value)}</b></td>
      <td class="dc-amount"><b>${amt(totalWriteOff.value)}</b></td>
      <td></td>
    </tr>`

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 8mm 8mm; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; padding: 0; color: #333; font-size: 14px; }

    .title { text-align: center; margin-bottom: 8px; }
    .company { font-size: 22px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 18px; font-weight: 600; margin-top: 4px; }

    .gather-no-row {
      display: flex; justify-content: space-between; align-items: baseline;
      padding: 2px 2px 6px; font-size: 14px;
    }
    .gather-no-row .gn { font-size: 16px; font-weight: 700; letter-spacing: 1px; }

    .header-grid {
      display: grid; grid-template-columns: 1fr 1fr 1fr 1fr;
      font-size: 14px; row-gap: 5px; column-gap: 10px;
      padding-bottom: 8px; margin-bottom: 10px;
      border-bottom: 1px solid #333;
    }
    .header-grid > div { padding: 2px 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .detail-table { width: 100%; border-collapse: collapse; font-size: 13px; table-layout: fixed; }
    .detail-table th, .detail-table td { border-bottom: 1px solid #999; padding: 5px 6px; text-align: center; overflow: hidden; line-height: 1.4; }
    .detail-table th { border-bottom: 1px solid #333; font-weight: 600; background: #f5f5f5; white-space: nowrap; }
    .detail-table thead { display: table-header-group; }
    .detail-table tr { page-break-inside: avoid; }

    /* 欄寬:A4 可用寬 ~733px,合計 730 */
    .dc-mode { width: 45px; }
    .dc-month { width: 70px; }
    .dc-date { width: 80px; }
    .dc-no { width: 130px; text-align: left !important; }
    .dc-inv { width: 90px; }
    .dc-amount { width: 80px; text-align: right !important; white-space: nowrap; }
    .dc-remark { text-align: left !important; }

    .footer-row td { border-top: 2px solid #333; border-bottom: none; font-weight: 600; font-size: 15px; padding: 8px 6px; }
  </style></head><body>
    <div class="title">
      <div class="company">佳立特有限公司</div>
      <div class="doc-type">應收沖銷單</div>
    </div>
    <div class="gather-no-row">
      <span>收款單號: <span class="gn">${escapeHtml(gatherNo)}</span></span>
      <span>製表日期: <b>${makeDate}</b></span>
    </div>
    <div class="header-grid">
      <div>客戶: <b>${txt(custText)}</b></div>
      <div>收款日期: <b>${txt(f.gather_date)}</b></div>
      <div>到期日: <b>${txt(f.check_due_date)}</b></div>
      <div>收款人: <b>${txt(adminText)}</b></div>

      <div>支票號碼: <b>${txt(f.check_no)}</b></div>
      <div>收票金額: <b>${amt(f.check_amount)}</b></div>
      <div>收現金額: <b>${amt(f.gather_amount)}</b></div>
      <div>取用預收貸款: <b>${amt(f.prepaid_credit_used)}</b></div>

      <div>開票銀行: <b>${txt(f.open_bank)}</b></div>
      <div>入票帳號: <b>${txt(bankText)}</b></div>
      <div>累入預收貸款: <b>${amt(prepaidCreditBalance.value)}</b></div>
      <div>預收貸款餘額: <b>${amt(prepaidCreditRemaining.value)}</b></div>

      <div>應收貨款: <b>${amt(totalReceivable.value)}</b></div>
      <div>可沖帳合計: <b>${amt(availableAmount.value)}</b></div>
      <div></div>
      <div></div>

      <div style="grid-column: span 4">備註: <b>${txt(f.remark)}</b></div>
    </div>
    <table class="detail-table">
      <thead>
        <tr>
          <th class="dc-mode">異動</th>
          <th class="dc-month">結帳月份</th>
          <th class="dc-date">交易日期</th>
          <th class="dc-no">單據號碼</th>
          <th class="dc-inv">發票號碼</th>
          <th class="dc-amount">未沖金額</th>
          <th class="dc-amount">折讓金額</th>
          <th class="dc-amount">其他扣額</th>
          <th class="dc-amount">沖銷金額</th>
          <th class="dc-remark">備註</th>
        </tr>
      </thead>
      <tbody>${detailBody}${footerRowHtml}</tbody>
    </table>
  </body></html>`
}

// === 合計 ===
// 收款金額 = 可沖帳合計 = 收票金額 + 收現金額 + 取用預收貸款
const rowGatherTotal = (r) => (r.check_amount || 0) + (r.gather_amount || 0) + (r.prepaid_credit_used || 0)
const footerGatherAmount = computed(() => items.value.reduce((s, r) => s + rowGatherTotal(r), 0))

function fmt(val) {
  if (val == null) return '0'
  return Math.round(Number(val)).toLocaleString('zh-TW')
}

onMounted(() => {
  loadOptions()
})

// === Dialog ===
const showDialog = ref(false)
const dialogTitle = ref('')
const editingId = ref(null)
const dialogLoading = ref(false)

useDialogBodyLock(showDialog)

const { hasPrev, hasNext, goPrev, goNext } = useRowNavigator({
  items,
  editingId,
  openEdit: (row) => openEdit(row),
})

// 編輯模式下「儲存後不關閉」勾選狀態,預設打勾
const keepOpenAfterSave = ref(true)

const emptyForm = () => ({
  gather_date: today(),
  customer_id: null,
  check_no: '',
  check_due_date: today(),
  check_amount: null,
  gather_amount: null,
  ship_total: 0,
  actual_amount: 0,
  gather_person_id: authStore.user?.id || null,
  bank_account_no: '',
  open_bank: '',
  ship_date_from: '',
  ship_date_to: '',
  close_month_from: '',
  close_month_to: '',
  remark: '',
  prepaid_credit_used: null,
  items: [],
})

const form = ref(emptyForm())

// 未沖銷明細
const detailRows = ref([])
const detailLoading = ref(false)

// 預收貸款
const prepaidCreditBalance = ref(0)

async function loadPrepaidCredit(customerId) {
  if (!customerId) {
    prepaidCreditBalance.value = 0
    return
  }
  try {
    const res = await getPrepaidCredit(customerId)
    prepaidCreditBalance.value = res.Data?.prepaid_credit_balance || 0
  } catch {
    prepaidCreditBalance.value = 0
  }
}

async function loadUncleared(customerId) {
  if (!customerId) {
    detailRows.value = []
    return
  }
  detailLoading.value = true
  try {
    const params = {}
    if (form.value.ship_date_from) params.date_from = form.value.ship_date_from
    if (form.value.ship_date_to) params.date_to = form.value.ship_date_to
    if (form.value.close_month_from) params.close_month_from = form.value.close_month_from
    if (form.value.close_month_to) params.close_month_to = form.value.close_month_to
    const res = await getUnclearedShipments(customerId, params)
    const rows = res.Data || []
    detailRows.value = rows.map((r) => ({
      shipment_id: r.id,
      shipment_mode_label: r.shipment_mode_label,
      close_month: r.close_month,
      shipment_date: r.shipment_date,
      shipment_no: r.shipment_no,
      invoice_no: r.invoice_no,
      uncleared_amount: r.uncleared_amount,
      discount_amount: null,
      other_deduct: null,
      write_off_amount: null,
      remark: '',
    }))
  } catch {
    detailRows.value = []
  } finally {
    detailLoading.value = false
  }
}

// 收款日期變更時同步到期日
watch(
  () => form.value.gather_date,
  (val) => {
    if (val && !editingId.value) {
      form.value.check_due_date = val
    }
  },
)

// 選客戶時自動載入未沖銷出貨單 + 預收貸款
watch(
  () => form.value.customer_id,
  (val) => {
    if (showDialog.value && !editingId.value) {
      loadUncleared(val)
      loadPrepaidCredit(val)
    }
  },
)

// === 計算值 ===
const totalReceivable = computed(() => detailRows.value.reduce((s, r) => s + (r.uncleared_amount || 0), 0))
const availableAmount = computed(() => (form.value.check_amount || 0) + (form.value.gather_amount || 0) + (form.value.prepaid_credit_used || 0))
const prepaidCreditRemaining = computed(() => (prepaidCreditBalance.value || 0) - (form.value.prepaid_credit_used || 0))
const totalWriteOff = computed(() => detailRows.value.reduce((s, r) => s + (r.write_off_amount || 0), 0))
const totalDetailDiscount = computed(() => detailRows.value.reduce((s, r) => s + (r.discount_amount || 0), 0))
const totalDetailOther = computed(() => detailRows.value.reduce((s, r) => s + (r.other_deduct || 0), 0))

function onPrepaidCreditChange(val) {
  if ((val || 0) > prepaidCreditBalance.value) {
    ElMessage.warning(`取用預收貸款不可大於累入預收貸款 ${fmt(prepaidCreditBalance.value)}`)
    form.value.prepaid_credit_used = 0
  }
}

const discountRefs = ref([])
const otherDeductRefs = ref([])
const writeOffRefs = ref([])
const remarkRefs = ref([])

// Enter 在沖銷金額：跳到同行備註（不自動帶入）
function focusRemark(idx) {
  nextTick(() => {
    const remarkEl = remarkRefs.value[idx]
    if (remarkEl) remarkEl.$el?.querySelector('input')?.focus()
  })
}

// 雙擊沖銷金額：帶入該列剩餘額，受可沖帳 pool 限制；負數列直接帶 rowMax
function onWriteOffDblClick(idx) {
  const row = detailRows.value[idx]
  const usedWriteOff = detailRows.value.reduce((s, r, i) => {
    if (i === idx) return s
    return s + (r.write_off_amount || 0)
  }, 0)
  const rowMax = (row.uncleared_amount || 0) - (row.discount_amount || 0) - (row.other_deduct || 0)
  if (rowMax >= 0) {
    const remainingPool = availableAmount.value - usedWriteOff
    row.write_off_amount = Math.max(0, Math.min(rowMax, remainingPool))
  } else {
    row.write_off_amount = rowMax
  }
}

// 雙擊折讓金額：帶入該列剩餘額（不受 pool 限制）
function onDiscountDblClick(idx) {
  const row = detailRows.value[idx]
  row.discount_amount = (row.uncleared_amount || 0) - (row.other_deduct || 0) - (row.write_off_amount || 0)
}

// 雙擊其他扣額：帶入該列剩餘額（不受 pool 限制）
function onOtherDeductDblClick(idx) {
  const row = detailRows.value[idx]
  row.other_deduct = (row.uncleared_amount || 0) - (row.discount_amount || 0) - (row.write_off_amount || 0)
}

// Tab 在 header 備註：跳到第一行折讓金額
function focusFirstDiscount() {
  nextTick(() => {
    const el = discountRefs.value[0]
    if (el) el.$el?.querySelector('input')?.focus()
  })
}

// Enter 在備註：跳到下一行折讓金額
function remarkNext(idx) {
  nextTick(() => {
    const nextEl = discountRefs.value[idx + 1]
    if (nextEl) nextEl.$el?.querySelector('input')?.focus()
  })
}

// blur 沖銷金額：驗證手動輸入超額（支援負數列）
function onWriteOffBlur(idx) {
  const row = detailRows.value[idx]
  if (row.write_off_amount == null || row.write_off_amount === '') return

  const max = (row.uncleared_amount || 0) - (row.discount_amount || 0) - (row.other_deduct || 0)
  // 正數列：write_off ∈ [0, max]；負數列：write_off ∈ [max, 0]
  const overshoot = max >= 0 ? row.write_off_amount > max || row.write_off_amount < 0 : row.write_off_amount < max || row.write_off_amount > 0
  if (overshoot) {
    ElMessage.warning(`沖銷金額不可超過未沖餘額 ${fmt(max)}`)
    row.write_off_amount = 0
    return
  }
  const totalWriteOffNow = detailRows.value.reduce((s, r) => s + (r.write_off_amount || 0), 0)
  if (totalWriteOffNow > availableAmount.value + 0.01) {
    ElMessage.warning('沖帳合計已超過可沖帳金額')
    row.write_off_amount = 0
  }
}

// 自動沖帳：先帶完所有負數列，再依序填正數列
function autoWriteOff() {
  detailRows.value.forEach((r) => {
    r.write_off_amount = 0
  })

  // 第一輪：負數列直接全帶（負數會擴大可用 pool）
  for (const row of detailRows.value) {
    const rowMax = (row.uncleared_amount || 0) - (row.discount_amount || 0) - (row.other_deduct || 0)
    if (rowMax < 0) row.write_off_amount = rowMax
  }
  // 第二輪：依序填正數列，總和不超過 availableAmount
  let used = detailRows.value.reduce((s, r) => s + (r.write_off_amount || 0), 0)
  for (const row of detailRows.value) {
    const rowMax = (row.uncleared_amount || 0) - (row.discount_amount || 0) - (row.other_deduct || 0)
    if (rowMax <= 0) continue
    const remaining = availableAmount.value - used
    if (remaining <= 0) break
    const fill = Math.min(rowMax, remaining)
    row.write_off_amount = fill
    used += fill
  }
}

async function openCreate() {
  dialogTitle.value = '新增收款單'
  editingId.value = null
  form.value = emptyForm()
  detailRows.value = []
  prepaidCreditBalance.value = 0
  showDialog.value = true
  dialogLoading.value = true
  try {
    await loadOptions()
  } finally {
    dialogLoading.value = false
  }
}

async function openEdit(row) {
  dialogTitle.value = '修改收款單'
  editingId.value = row.id
  form.value = emptyForm()
  detailRows.value = []
  prepaidCreditBalance.value = 0
  showDialog.value = true
  dialogLoading.value = true
  try {
    const [, res] = await Promise.all([loadOptions(), getGather(row.id)])
    const d = res.Data

    // 載入客戶的預收貸款餘額（需加回本筆已取用的，因為 API 回的是扣除本筆後的餘額）
    await loadPrepaidCredit(d.customer_id)
    prepaidCreditBalance.value = (prepaidCreditBalance.value || 0) + (d.prepaid_credit_used || 0)

    form.value = {
      gather_date: d.gather_date,
      customer_id: d.customer_id,
      check_no: d.check_no || '',
      check_due_date: d.check_due_date || '',
      check_amount: d.check_amount || 0,
      gather_amount: d.gather_amount || 0,
      ship_total: d.ship_total || 0,
      actual_amount: d.actual_amount || 0,
      gather_person_id: d.gather_person_id,
      bank_account_no: d.bank_account_no || '',
      open_bank: d.open_bank || '',
      ship_date_from: '',
      ship_date_to: '',
      close_month_from: '',
      close_month_to: '',
      remark: d.remark || '',
      prepaid_credit_used: d.prepaid_credit_used || 0,
      items: [],
    }

    // 載入排除本筆 gather 後的未沖銷出貨單（取得正確的未沖金額）
    const unclearedRes = await getUnclearedShipmentsExclude(d.customer_id, editingId.value)
    const unclearedList = unclearedRes.Data || []
    const unclearedMap = new Map()
    for (const u of unclearedList) {
      unclearedMap.set(u.id, u)
    }

    // 載入已有 items（以 shipment_id 去重）
    const existingItems = d.items || []
    const existingMap = new Map()
    for (const item of existingItems) {
      if (!existingMap.has(item.shipment_id)) {
        existingMap.set(item.shipment_id, item)
      }
    }

    const seen = new Set()
    const merged = []

    // 先加已有的 items（跳過全為 0 的）
    for (const item of existingItems) {
      if (seen.has(item.shipment_id)) continue
      if (!item.write_off_amount && !item.discount_amount) continue
      seen.add(item.shipment_id)
      const ship = item.shipment || {}
      // 未沖金額：使用 gather_detail 記錄的出貨金額（= 出貨單應收金額）
      const unclearedAmount = item.ship_amount || 0
      merged.push({
        shipment_id: item.shipment_id,
        shipment_mode_label: ship.shipment_mode === 4 ? '退貨' : '出貨',
        close_month: ship.close_month || '',
        shipment_date: item.ship_date || ship.shipment_date || '',
        shipment_no: ship.shipment_no || '',
        invoice_no: ship.invoice_no || '',
        uncleared_amount: unclearedAmount,
        discount_amount: item.discount_amount || 0,
        other_deduct: item.other_deduct || 0,
        write_off_amount: item.write_off_amount || 0,
        remark: item.remark || '',
      })
    }

    merged.sort((a, b) => a.shipment_date.localeCompare(b.shipment_date))
    detailRows.value = merged
  } catch (err) {
    ElMessage.error('載入收款單失敗')
    showDialog.value = false
  } finally {
    dialogLoading.value = false
  }
}

const submitting = ref(false)

async function submitForm() {
  if (submitting.value) return
  if (!form.value.customer_id) {
    ElMessage.warning('請選擇客戶')
    return
  }
  if (!form.value.gather_date) {
    ElMessage.warning('請輸入收款日期')
    return
  }

  // 可沖帳合計不可為 0
  if (!availableAmount.value) {
    ElMessage.warning('可沖帳合計為 0，無法建立沖銷單')
    return
  }

  // 沖銷金額合計不可大於可沖帳合計
  const totalWriteOffNow = detailRows.value.reduce((s, r) => s + (r.write_off_amount || 0), 0)
  if (totalWriteOffNow - availableAmount.value > 0.01) {
    ElMessage.warning(`沖銷合計 ${fmt(totalWriteOffNow)} 大於可沖帳合計 ${fmt(availableAmount.value)}，無法儲存`)
    return
  }

  const activeItems = detailRows.value
    .filter((r) => !!r.write_off_amount || !!r.discount_amount || !!r.other_deduct)
    .map((r) => ({
      shipment_id: r.shipment_id,
      ship_date: r.shipment_date,
      ship_amount: r.uncleared_amount || 0,
      discount_amount: r.discount_amount || 0,
      other_deduct: r.other_deduct || 0,
      write_off_amount: r.write_off_amount || 0,
      remark: r.remark || '',
    }))

  const payload = {
    gather_date: form.value.gather_date,
    customer_id: form.value.customer_id,
    check_no: form.value.check_no,
    check_due_date: form.value.check_due_date,
    check_amount: form.value.check_amount || 0,
    gather_amount: form.value.gather_amount || 0,
    discount_amount: totalDetailDiscount.value,
    other_deduct: totalDetailOther.value,
    ship_total: totalReceivable.value,
    actual_amount: (form.value.check_amount || 0) + (form.value.gather_amount || 0),
    prepaid_credit_used: form.value.prepaid_credit_used || 0,
    gather_person_id: form.value.gather_person_id,
    open_bank: form.value.open_bank,
    bank_account_no: form.value.bank_account_no,
    start_brand_id: '',
    end_brand_id: '',
    remark: form.value.remark,
    items: activeItems,
  }

  submitting.value = true
  try {
    const wasEditing = !!editingId.value
    if (editingId.value) {
      await updateGather(editingId.value, payload)
      ElMessage.success('更新成功')
    } else {
      await createGather(payload)
      ElMessage.success('新增成功')
    }
    if (!(wasEditing && keepOpenAfterSave.value)) {
      showDialog.value = false
    }
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  } finally {
    submitting.value = false
  }
}

async function handleDelete(row) {
  await ElMessageBox.confirm(`確定要刪除收款單「${row.gather_no}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteGather(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '刪除失敗')
  }
}
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">應收沖銷作業</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增收款單
      </el-button>
    </div>

    <el-card>
      <div class="search-grid mb-4">
        <div class="search-field">
          <label>收款單號</label>
          <el-input v-model="search" placeholder="收款單號" clearable size="default" @keydown.enter="handleSearch" />
        </div>
        <div class="search-field">
          <label>入票帳號</label>
          <el-select v-model="filterBankAccountNo" placeholder="全部" clearable filterable size="default" style="width: 100%">
            <el-option v-for="b in banks" :key="b.id" :label="`${b.account_no} ${b.name}`" :value="b.account_no" />
          </el-select>
        </div>
        <div class="search-field">
          <label>支票號碼</label>
          <el-input v-model="filterCheckNo" placeholder="支票號碼" clearable size="default" @keydown.enter="handleSearch" />
        </div>
        <div class="search-field">
          <label>到期日</label>
          <div class="date-range-group">
            <el-input v-model="filterDueDateFrom" placeholder="YYYYMMDD" clearable size="default" @keydown.enter="handleSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterDueDateTo" placeholder="YYYYMMDD" clearable size="default" @keydown.enter="handleSearch" />
          </div>
        </div>
        <div class="search-field">
          <label>客戶</label>
          <el-select
            v-model="filterCustomerId"
            placeholder="全部"
            clearable
            filterable
            :filter-method="customerFilterMethod"
            @visible-change="onCustomerVisibleChange"
            size="default"
            style="width: 100%"
            v-bind="customersBind"
          >
            <el-option v-for="c in displayedCustomers" :key="c.id" :label="`${c.code}-${c.name}`" :value="c.id" />
          </el-select>
        </div>
        <div class="search-field">
          <label>收款日期</label>
          <div class="date-range-group">
            <el-input v-model="filterDateFrom" placeholder="YYYYMMDD" clearable size="default" @keydown.enter="handleSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterDateTo" placeholder="YYYYMMDD" clearable size="default" @keydown.enter="handleSearch" />
          </div>
        </div>
        <div class="search-field" />
        <div class="search-field search-btn-field">
          <el-button type="warning" :loading="printLoading" :disabled="loading || !items.length" @click="handlePrint">列印</el-button>
          <el-button type="primary" @click="handleSearch">搜尋</el-button>
        </div>
      </div>

      <el-table v-loading="loading" :data="displayedItems" stripe>
        <el-table-column prop="gather_no" label="收款單號" width="180" />
        <el-table-column prop="gather_date" label="收款日期" width="120" />
        <el-table-column label="客戶編號" width="100">
          <template #default="{ row }">{{ row.customer?.code }}</template>
        </el-table-column>
        <el-table-column label="客戶簡稱" min-width="140">
          <template #default="{ row }">{{ row.customer?.short_name || row.customer?.name }}</template>
        </el-table-column>
        <el-table-column prop="check_no" label="支票號碼" width="120" />
        <el-table-column prop="check_due_date" label="到期日" width="100" />
        <el-table-column label="收款金額" width="120" align="right">
          <template #default="{ row }">{{ fmt(rowGatherTotal(row)) }}</template>
        </el-table-column>
        <el-table-column prop="bank_account_no" label="入票帳號" width="140" />
        <el-table-column label="操作" width="220">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-button class="btn-danger" @click="handleDelete(row)">刪除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <!-- 合計 -->
      <div v-if="items.length" class="list-footer">
        <span>合計</span>
        <span
          >收款金額: <b>{{ fmt(footerGatherAmount) }}</b></span
        >
      </div>

      <div class="mt-4 flex justify-end">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[50, 100, 200, 500]"
          layout="total, sizes, prev, pager, next"
          @current-change="handlePageChange"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <!-- 新增/編輯 Dialog -->
    <el-dialog v-model="showDialog" top="1vh" :close-on-click-modal="false" class="crud-dialog gather-dialog" :destroy-on-close="true">
      <template #header>
        <div style="display: flex; align-items: center; gap: 16px">
          <span>{{ dialogTitle }}</span>
          <span v-if="editingId" class="font-600" style="color: var(--el-color-primary)">{{ items.find((i) => i.id === editingId)?.gather_no }}</span>
        </div>
      </template>
      <div v-loading="dialogLoading || submitting" class="gather-form">
        <!-- Row 1: 交易日期(2格) + 結帳月份(2格) -->
        <div class="header-grid">
          <div class="form-field">
            <label>交易日期</label>
            <el-input v-model="form.ship_date_from" placeholder="起始 YYYYMMDD" size="default" :disabled="!!form.customer_id" />
          </div>
          <div class="form-field">
            <label>~</label>
            <el-input v-model="form.ship_date_to" placeholder="結束 YYYYMMDD" size="default" :disabled="!!form.customer_id" />
          </div>
          <div class="form-field">
            <label>結帳月份</label>
            <el-input v-model="form.close_month_from" placeholder="起始 YYYYMM" size="default" :disabled="!!form.customer_id" />
          </div>
          <div class="form-field">
            <label>~</label>
            <el-input v-model="form.close_month_to" placeholder="結束 YYYYMM" size="default" :disabled="!!form.customer_id" />
          </div>
        </div>
        <!-- Row 2: 客戶 收款日期 到期日 收款人 -->
        <div class="header-grid">
          <div class="form-field">
            <label>客戶</label>
            <el-select
              v-model="form.customer_id"
              placeholder="請選擇"
              clearable
              filterable
              :filter-method="customerFilterMethod"
              @visible-change="onCustomerVisibleChange"
              size="default"
              style="width: 100%"
              :disabled="!!editingId"
              v-bind="customersBind"
            >
              <el-option v-for="c in displayedCustomers" :key="c.id" :label="`${c.code}-${c.name}`" :value="c.id" />
            </el-select>
          </div>
          <div class="form-field">
            <label>收款日期</label>
            <el-input v-model="form.gather_date" placeholder="YYYYMMDD" size="default" />
          </div>
          <div class="form-field">
            <label>到期日</label>
            <el-input v-model="form.check_due_date" placeholder="YYYYMMDD" size="default" />
          </div>
          <div class="form-field">
            <label>收款人</label>
            <el-select
              v-model="form.gather_person_id"
              placeholder="請選擇"
              clearable
              filterable
              size="default"
              style="width: 100%"
              v-bind="adminsBind"
            >
              <el-option v-for="a in admins" :key="a.id" :label="`${a.account} ${a.name}`" :value="a.id" />
            </el-select>
          </div>
        </div>
        <!-- Row 3: 支票號碼 收票金額 收現金額 取用預收貸款 -->
        <div class="header-grid">
          <div class="form-field">
            <label>支票號碼</label>
            <el-input v-model="form.check_no" size="default" />
          </div>
          <div class="form-field">
            <label>收票金額</label>
            <el-input-number v-model="form.check_amount" :min="0" :controls="false" size="default" style="width: 100%" />
          </div>
          <div class="form-field">
            <label>收現金額</label>
            <el-input-number v-model="form.gather_amount" :min="0" :controls="false" size="default" style="width: 100%" />
          </div>
          <div class="form-field">
            <label>取用預收貸款</label>
            <el-input-number
              v-model="form.prepaid_credit_used"
              :min="0"
              :controls="false"
              size="default"
              style="width: 100%"
              @change="onPrepaidCreditChange"
            />
          </div>
        </div>
        <!-- Row 4: 開票銀行 入票帳號 累入預收貸款 預收貸款餘額 -->
        <div class="header-grid">
          <div class="form-field">
            <label>開票銀行</label>
            <el-input v-model="form.open_bank" size="default" />
          </div>
          <div class="form-field">
            <label>入票帳號</label>
            <el-select v-model="form.bank_account_no" placeholder="請選擇" clearable filterable size="default" style="width: 100%">
              <el-option v-for="b in banks" :key="b.id" :label="`${b.account_no} ${b.name}`" :value="b.account_no" />
            </el-select>
          </div>
          <div class="form-field">
            <label>累入預收貸款</label>
            <span class="computed-value">{{ fmt(prepaidCreditBalance) }}</span>
          </div>
          <div class="form-field">
            <label>預收貸款餘額</label>
            <span class="computed-value">{{ fmt(prepaidCreditRemaining) }}</span>
          </div>
        </div>
        <!-- Row 5: 應收貨款 可沖帳合計 -->
        <div class="header-grid">
          <div class="form-field">
            <label>應收貨款</label>
            <span class="computed-value">{{ fmt(totalReceivable) }}</span>
          </div>
          <div class="form-field">
            <label>可沖帳合計</label>
            <span class="computed-value highlight">{{ fmt(availableAmount) }}</span>
          </div>
          <div class="form-field"></div>
          <div class="form-field"></div>
        </div>
        <!-- Row 5: 備註(3格) + 自動沖帳按鈕 -->
        <div class="header-grid" style="margin-bottom: 8px">
          <div class="form-field" style="grid-column: span 3">
            <label>備註</label>
            <el-input v-model="form.remark" size="default" @keydown.tab.prevent="focusFirstDiscount" />
          </div>
          <div class="form-field justify-end">
            <el-button type="primary" size="default" @click="autoWriteOff" tabindex="-1">自動沖帳</el-button>
          </div>
        </div>

        <!-- 沖銷明細 -->
        <div class="section-title">沖銷明細</div>

        <div v-loading="detailLoading" class="detail-table-wrap">
          <table class="detail-table">
            <thead>
              <tr>
                <th style="width: 50px">異動</th>
                <th style="width: 80px">結帳月份</th>
                <th style="width: 90px">交易日期</th>
                <th style="width: 150px">單據號碼</th>
                <th style="width: 100px">發票號碼</th>
                <th style="width: 110px">未沖金額</th>
                <th style="width: 110px">折讓金額</th>
                <th style="width: 110px">其他扣額</th>
                <th style="width: 110px">沖銷金額</th>
                <th>備註</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, idx) in detailRows" :key="row.shipment_id">
                <td class="center">{{ row.shipment_mode_label }}</td>
                <td class="center">{{ row.close_month }}</td>
                <td class="center">{{ row.shipment_date }}</td>
                <td>{{ row.shipment_no }}</td>
                <td>{{ row.invoice_no }}</td>
                <td class="right">{{ fmt(row.uncleared_amount) }}</td>
                <td>
                  <el-input-number
                    :ref="(el) => (discountRefs[idx] = el)"
                    v-model="row.discount_amount"
                    :controls="false"
                    size="default"
                    style="width: 100%"
                    @keydown.enter.prevent="otherDeductRefs[idx]?.$el?.querySelector('input')?.focus()"
                    @dblclick="onDiscountDblClick(idx)"
                  />
                </td>
                <td>
                  <el-input-number
                    :ref="(el) => (otherDeductRefs[idx] = el)"
                    v-model="row.other_deduct"
                    :controls="false"
                    size="default"
                    style="width: 100%"
                    @keydown.enter.prevent="writeOffRefs[idx]?.$el?.querySelector('input')?.focus()"
                    @dblclick="onOtherDeductDblClick(idx)"
                  />
                </td>
                <td>
                  <el-input-number
                    :ref="(el) => (writeOffRefs[idx] = el)"
                    v-model="row.write_off_amount"
                    :controls="false"
                    size="default"
                    style="width: 100%"
                    @keydown.enter.prevent="focusRemark(idx)"
                    @dblclick="onWriteOffDblClick(idx)"
                    @blur="onWriteOffBlur(idx)"
                  />
                </td>
                <td>
                  <el-input :ref="(el) => (remarkRefs[idx] = el)" v-model="row.remark" size="default" @keydown.enter.prevent="remarkNext(idx)" />
                </td>
              </tr>
            </tbody>
            <tfoot v-if="detailRows.length">
              <tr class="footer-row">
                <td colspan="5" class="right font-600">合計</td>
                <td class="right font-600">{{ fmt(totalReceivable) }}</td>
                <td class="right font-600">{{ fmt(totalDetailDiscount) }}</td>
                <td class="right font-600">{{ fmt(totalDetailOther) }}</td>
                <td class="right font-600">{{ fmt(totalWriteOff) }}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
          <div v-if="!detailRows.length && !detailLoading" class="empty-detail">
            {{ form.customer_id ? '該客戶目前無未沖銷出貨單' : '請先選擇客戶' }}
          </div>
        </div>
      </div>
      <template #footer>
        <div class="flex items-center justify-between">
          <RowNavigator
            v-if="editingId"
            v-model="keepOpenAfterSave"
            :has-prev="hasPrev"
            :has-next="hasNext"
            :loading="dialogLoading || submitting"
            @prev="goPrev"
            @next="goNext"
          />
          <span v-else />
          <div class="flex gap-2">
            <el-button v-if="editingId" type="warning" :loading="dialogPrintLoading" @click="handleDialogPrint">列印</el-button>
            <el-button @click="showDialog = false">取消</el-button>
            <el-button type="primary" :loading="submitting" @click="submitForm">確認</el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.search-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px 16px;
  align-items: end;
}

.search-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.search-field label {
  font-size: 13px;
  color: #606266;
  white-space: nowrap;
}

.search-btn-field {
  flex-direction: row;
  justify-content: flex-end;
  align-items: flex-end;
  gap: 8px;
}

.date-range-group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.date-range-group .range-sep {
  color: #999;
  flex-shrink: 0;
}

.list-footer {
  display: flex;
  gap: 24px;
  padding: 12px 0;
  font-size: 13px;
  border-top: 2px solid #e8e8e8;
  margin-top: 8px;
}

.gather-form .section-title {
  font-size: 15px;
  font-weight: 600;
  margin-bottom: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid #e8e8e8;
  display: flex;
  align-items: center;
}

.header-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  gap: 8px;
  margin-bottom: 6px;
}

.form-field {
  display: flex;
  align-items: center;
  gap: 6px;
}

.form-field label {
  font-size: 14px;
  color: #606266;
  white-space: nowrap;
  flex-shrink: 0;
}

.date-range {
  display: flex;
  align-items: center;
  gap: 4px;
}

.range-sep {
  color: #999;
}

.computed-value {
  font-weight: 600;
  font-size: 14px;
  padding: 4px 0;
}

.computed-value.highlight {
  color: #e6a23c;
}

.detail-table-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
}

.detail-table {
  width: 100%;
  border-collapse: collapse;
  white-space: nowrap;
}

.detail-table th,
.detail-table td {
  padding: 6px 8px;
  border: 1px solid #e8e8e8;
}

.detail-table th {
  background: #fafafa;
  font-weight: 600;
  position: sticky;
  top: 0;
  z-index: 1;
  text-align: center;
}

.detail-table .center {
  text-align: center;
}

.detail-table .right {
  text-align: right;
}

.detail-table .footer-row td {
  position: sticky;
  bottom: 0;
  z-index: 1;
  background: #f5f5f5;
  border-top: 2px solid #ccc;
}

.font-600 {
  font-weight: 600;
}

.empty-detail {
  padding: 40px;
  text-align: center;
  color: #999;
}
</style>

<style>
.gather-dialog.el-dialog.crud-dialog {
  width: 90vw !important;
  max-width: none;
  height: 90vh;
}

.gather-dialog .el-dialog__body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.gather-dialog .gather-form {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* 應收沖銷 dialog 內容很密,字體還原到 Element Plus 預設(覆寫 .crud-dialog 的 19px) */
.gather-dialog .el-input__inner,
.gather-dialog .el-input__inner::placeholder,
.gather-dialog .el-input-number .el-input__inner,
.gather-dialog .el-select .el-input__inner,
.gather-dialog .el-select__placeholder,
.gather-dialog .el-select-v2__placeholder,
.gather-dialog .el-range-input,
.gather-dialog .el-range-input::placeholder,
.gather-dialog .el-textarea__inner,
.gather-dialog .el-form-item__label,
.gather-dialog .el-form-item__content span {
  font-size: 14px !important;
}
</style>
