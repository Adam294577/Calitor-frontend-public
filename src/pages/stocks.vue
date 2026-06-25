<script setup>
import { getStocks, getStock, createStock, updateStock, deleteStock } from '@/api/stock'
import { today } from '@/utils/date'
import { sortItemsByModelCode } from '@/utils/modelCodeSort'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { calcCloseMonth } from '@/utils/closeMonth'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useRowNavigator } from '@/hooks/useRowNavigator'
import { useAuthStore } from '@/stores/useAuthStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import SizeQtyTable from '@/components/SizeQtyTable.vue'
import BarcodeStockDialog from '@/components/BarcodeStockDialog.vue'
import { buildStockPrintHeaderHtml } from '@/pages/stockPrintHeader.js'

const authStore = useAuthStore()
const optionsStore = useOptionsStore()
const { customersBind, vendorsBind, adminsBind } = useOptionsBindings()

// === 列表資料 ===
const items = ref([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(50)
const loading = ref(false)
const search = ref('')
const filterCustomerId = ref(null)
const filterVendorId = ref(null)
const filterDateFrom = ref('')
const filterDateTo = ref(today())

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)
const vendors = computed(() => optionsStore.vendors)
// 廠商下拉:code 前綴優先,輸入 54 時 540/541 排在 054/154 前
const { displayed: displayedVendors, filterMethod: vendorFilterMethod, onVisibleChange: onVendorVisibleChange } = useCodeQueryFilter(vendors)
const admins = computed(() => optionsStore.admins)
const currencies = computed(() => optionsStore.currencies)

const branchCustomers = computed(() => customers.value.filter((c) => c.branch_code))

// 庫點下拉:code 前綴優先
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchCustomers)

async function loadOptions() {
  // currencies 已併入 optionsStore,不需再個別呼叫
  await optionsStore.load()
  // 庫點預設帶 01(同新增 dialog)
  if (filterCustomerId.value === null) {
    const branch01 = branchCustomers.value.find((c) => c.code === '01')
    if (branch01) filterCustomerId.value = branch01.id
  }
}

// === 列表查詢 ===
async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    const params = { page: currentPage.value, page_size: pageSize.value }
    if (search.value) params.search = search.value
    if (filterCustomerId.value) params.customer_id = filterCustomerId.value
    if (filterVendorId.value) params.vendor_id = filterVendorId.value
    if (filterDateFrom.value) params.date_from = filterDateFrom.value
    if (filterDateTo.value) params.date_to = filterDateTo.value
    const res = await getStocks(params)
    items.value = res.Data || []
    total.value = res.Total || 0
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入進貨單失敗')
  } finally {
    loading.value = false
  }
}

function doSearch() {
  currentPage.value = 1
  fetchData()
}

function resetSearch() {
  search.value = ''
  // 重置時 filterCustomerId 維持預設 01 庫點(同新增 dialog)
  const branch01 = branchCustomers.value.find((c) => c.code === '01')
  filterCustomerId.value = branch01?.id || null
  filterVendorId.value = null
  filterDateFrom.value = ''
  filterDateTo.value = today()
  currentPage.value = 1
  fetchData()
}

function handlePageChange(page) {
  currentPage.value = page
  fetchData()
}
function handleSizeChange(size) {
  pageSize.value = size
  currentPage.value = 1
  fetchData()
}

onMounted(() => {
  loadOptions()
})

// === Dialog ===
const showDialog = ref(false)
const dialogTitle = ref('')
const editingId = ref(null)
const formRef = ref(null)
const dialogLoading = ref(false)
// 列印用獨立 ref:從 detail API 載入,不依賴 items.value(避免 list filter 排除目標筆時印出空白)
const printStockNo = ref('')
const printVendor = ref({}) // 列印用完整廠商資料(含 phone1/company_address)
const printBranchCustomer = ref({}) // 列印用完整進貨庫點資料(含 shipping_address/phone1)

useDialogBodyLock(showDialog)

const { hasPrev, hasNext, goPrev, goNext } = useRowNavigator({
  items,
  editingId,
  openEdit: (row) => openEdit(row),
})

// 編輯模式下「儲存後不關閉」勾選狀態,預設打勾
const keepOpenAfterSave = ref(true)

const emptyForm = () => ({
  stock_date: today(),
  customer_id: null,
  vendor_id: null,
  vendor_stock_no: '',
  stock_mode: 1,
  deal_mode: 1,
  fill_person_id: authStore.user?.id || null,
  close_month: calcCloseMonth(today()),
  remark: '',
  tax_mode: 1,
  tax_rate: 5,
  tax_amount: 0,
  discount_percent: 100,
  discount_amount: 0,
  invoice_date: '',
  invoice_no: '',
  invoice_amount: 0,
  charge_amount: 0,
  items: [],
})

const form = ref(emptyForm())

// === Dirty 追蹤 ===
// 編輯狀態下 form 任何欄位變更 → dirty=true → 列印按鈕變「儲存並列印」,
// 強制先 save 再列印,避免列印結果與 DB 不一致(改了未存就列印再取消)
const SNAPSHOT_EXCLUDE = new Set(['_product', '_sizeOptions', '_sizeGroups', '_sizeQty', '_colorName', '_purchaseNo', '_selectId', '_purchaseItemId'])
function snapshotKey(f) {
  return JSON.stringify(f, (key, val) => (SNAPSHOT_EXCLUDE.has(key) ? undefined : val))
}
const initialFormSnapshot = ref('')
function snapshotForm() {
  initialFormSnapshot.value = snapshotKey(form.value)
}
const isFormDirty = computed(() => {
  if (!editingId.value) return false
  if (!initialFormSnapshot.value) return false
  return snapshotKey(form.value) !== initialFormSnapshot.value
})

// 編輯模式下，是否允許切換進貨庫點／廠商（後端依本單是否已對帳付款或關聯採購單判斷）
const canChangeParty = ref(true)

// 切換進貨庫點：明細沿用，由使用者自行確認是否需要調整
function onCustomerChange(val) {
  form.value.customer_id = val
}

// 結帳月份由前端 env VITE_CLOSE_MONTH_DAY 決定結帳日,預設 26;統一邏輯見 @/utils/closeMonth
watch(
  () => form.value.stock_date,
  (date) => {
    if (!editingId.value) {
      const cm = calcCloseMonth(date)
      if (cm) form.value.close_month = cm
    }
  },
)

const rules = {
  stock_date: [{ required: true, message: '請選擇日期', trigger: 'blur' }],
  customer_id: [{ required: true, message: '請選擇庫點', trigger: 'change' }],
  vendor_id: [{ required: true, message: '請選擇廠商', trigger: 'change' }],
}

// 切換廠商：明細沿用，由使用者自行確認是否需要調整
function onVendorChange(val) {
  form.value.vendor_id = val
}

const editingCustomerLabel = ref('')
const editingVendorLabel = ref('')

async function openCreate({ keepDialogOpen = false } = {}) {
  if (dialogLoading.value) return
  dialogTitle.value = '新增進貨單'
  editingId.value = null
  form.value = emptyForm()
  editingCustomerLabel.value = ''
  editingVendorLabel.value = ''
  canChangeParty.value = true
  activeItemIndex.value = null
  printStockNo.value = ''
  printVendor.value = {}
  printBranchCustomer.value = {}
  if (!keepDialogOpen) showDialog.value = true
  dialogLoading.value = true
  try {
    // 連續新增時 dialog 不關,options 已載過,不重抓
    if (!keepDialogOpen) await loadOptions()
    const branch01 = branchCustomers.value.find((c) => c.code === '01')
    if (branch01) form.value.customer_id = branch01.id
  } finally {
    dialogLoading.value = false
  }
  if (keepDialogOpen) {
    nextTick(() => {
      formRef.value?.clearValidate()
      focusFirstField()
    })
  }
}

function focusFirstField() {
  // 用 formRef.$el 為 query 起點,避免多 tab/巢狀 dialog 時 document.querySelector 抓到別張單的 dialog
  const root = formRef.value?.$el
  const target = root?.querySelector('input.el-input__inner, .el-select__wrapper input')
  target?.focus()
}

async function openEdit(row) {
  if (dialogLoading.value) return
  dialogTitle.value = '修改進貨單'
  editingId.value = row.id
  form.value = emptyForm()
  activeItemIndex.value = null // 上/下筆切換時也要清,避免父層持有上一筆的選中索引
  initialFormSnapshot.value = '' // 清掉上次的快照,避免 loading 期間誤判 dirty 讓按鈕閃爍
  showDialog.value = true
  dialogLoading.value = true
  try {
    const [, res] = await Promise.all([loadOptions(), getStock(row.id)])
    const data = res.Data || {}
    const d = data.stock || data
    const cust = d.customer || row.customer
    const vend = d.vendor || row.vendor
    editingCustomerLabel.value = cust ? `${cust.code} ${cust.name}` : `客戶 #${d.customer_id}`
    editingVendorLabel.value = vend ? `${vend.code} ${vend.name}` : `廠商 #${d.vendor_id}`
    canChangeParty.value = data.can_change_party !== false
    printStockNo.value = d.stock_no || ''
    printVendor.value = vend || {}
    printBranchCustomer.value = cust || {}
    const purchaseNoMap = data.purchase_no_map || {}
    form.value = {
      stock_date: d.stock_date,
      customer_id: d.customer_id,
      vendor_id: d.vendor_id,
      vendor_stock_no: d.vendor_stock_no || '',
      stock_mode: d.stock_mode,
      deal_mode: d.deal_mode,
      fill_person_id: d.fill_person_id,
      close_month: d.close_month || '',
      remark: d.remark || '',
      tax_mode: d.tax_mode,
      tax_rate: d.tax_rate,
      tax_amount: d.tax_amount || 0,
      discount_percent: d.discount_percent || 100,
      discount_amount: d.discount_amount || 0,
      invoice_date: d.invoice_date || '',
      invoice_no: d.invoice_no || '',
      invoice_amount: d.invoice_amount || 0,
      charge_amount: d.charge_amount || 0,
      items: (d.items || []).map((item) => {
        const options = item.size_group?.options || []
        const sizeQty = {}
        for (const s of item.sizes || []) {
          sizeQty[s.size_option_id] = s.qty
        }
        options.forEach((o) => {
          if (!(o.id in sizeQty)) sizeQty[o.id] = 0
        })

        const groups = []
        if (item.product?.size1_group) groups.push(item.product.size1_group)
        if (item.product?.size2_group) groups.push(item.product.size2_group)
        if (item.product?.size3_group) groups.push(item.product.size3_group)

        // 取商品顏色
        const cat5Map = (item.product?.category_maps || []).find((m) => m.category_type === 5)
        const colorName = cat5Map?.category5?.name || ''

        // 從 purchase_no_map 取得採購單號（後端 GetStock 透過 PurchaseItem 反查 Purchase 回傳）
        const purchaseNo = purchaseNoMap[item.purchase_item_id] || ''

        return {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          purchase_item_id: item.purchase_item_id,
          item_order: item.item_order,
          advice_price: item.advice_price,
          discount: item.discount,
          purchase_price: item.purchase_price,
          non_tax_price: item.non_tax_price,
          sizes: options.map((o) => ({ size_option_id: o.id, qty: sizeQty[o.id] || 0 })),
          _sizeOptions: options,
          _sizeGroups: groups,
          _product: item.product,
          _sizeQty: sizeQty,
          _colorName: colorName,
          _purchaseItemId: item.purchase_item_id,
          _purchaseNo: purchaseNo,
          _selectId: item.purchase_item_id ? `pi-${item.purchase_item_id}` : null,
        }
      }),
    }
    // 若舊資料仍帶 purchase_id（legacy），忽略即可
    // 舊資料的 item_order 可能不是自然序,開啟視窗時也排一次,
    // 讓畫面立刻顯示與報表/列印一致的順序。
    form.value.items = sortItemsByModelCode(form.value.items)
  } catch (err) {
    ElMessage.error('載入進貨單失敗')
    showDialog.value = false
  } finally {
    dialogLoading.value = false
  }
  // 等 watch(taxAmount) 自動同步完成後再拍快照,確保未改動 → dirty=false
  await nextTick()
  snapshotForm()
}

function onDialogOpen() {
  nextTick(() => formRef.value?.clearValidate())
}

const submitting = ref(false)

async function submitForm({ continueMode = false, printAfter = false } = {}) {
  if (submitting.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }

  const emptyRows = form.value.items.filter((i) => !i.product_id)
  const zeroQtyRows = form.value.items.filter((i) => i.product_id && (!i._sizeQty || Object.values(i._sizeQty).every((q) => !q)))
  const warnings = []
  if (emptyRows.length) warnings.push(`${emptyRows.length} 列尚未選擇商品（將自動移除）`)
  if (zeroQtyRows.length) warnings.push(`${zeroQtyRows.length} 列數量為 0`)
  if (!form.value.items.some((i) => i.product_id)) {
    ElMessage.warning('請至少新增一筆商品明細')
    return
  }
  if (warnings.length) {
    try {
      await ElMessageBox.confirm(warnings.join('\n') + '\n\n確定要儲存嗎？', '提示', { type: 'warning' })
    } catch {
      return
    }
  }

  // 依 model_code 自然序重排(對齊後端覆寫邏輯),
  // 「儲存後不關閉」時畫面立刻顯示與 DB 一致的順序。
  form.value.items = sortItemsByModelCode(form.value.items)

  const payload = {
    ...form.value,
    items: form.value.items
      .filter((item) => item.product_id)
      .map((item, idx) => ({
        product_id: item.product_id,
        size_group_id: item.size_group_id,
        purchase_item_id: item.purchase_item_id || null,
        item_order: idx,
        advice_price: item.advice_price,
        discount: item.discount,
        purchase_price: item.purchase_price,
        non_tax_price: item.non_tax_price,
        sizes: (item.sizes || []).filter((s) => s.qty > 0),
      })),
  }

  submitting.value = true
  try {
    if (editingId.value) {
      await updateStock(editingId.value, payload)
      ElMessage.success('更新成功')
    } else {
      await createStock(payload)
      ElMessage.success('新增成功')
    }
    if (continueMode && !editingId.value) {
      await fetchData()
      await openCreate({ keepDialogOpen: true })
    } else if (printAfter && editingId.value) {
      // 儲存並列印:重新載入該筆,確保列印用 DB 最新資料
      const id = editingId.value
      await fetchData()
      const row = items.value.find((i) => i.id === id) || { id }
      await openEdit(row)
      await nextTick()
      handlePrint()
    } else if (editingId.value && keepOpenAfterSave.value) {
      fetchData()
    } else {
      showDialog.value = false
      fetchData()
    }
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  } finally {
    submitting.value = false
  }
}

// ================= 條碼輸入進貨 =================
// 抽到 @/components/BarcodeStockDialog.vue
const showBarcodeDialog = ref(false)

async function handleDelete(row) {
  await ElMessageBox.confirm(`確定要刪除進貨單「${row.stock_no}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteStock(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '刪除失敗')
  }
}

// === 摘要計算 ===
const activeItemIndex = ref(null)

const summaryNameSpec = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  if (!item?._product) return '-'
  return item._product.name_spec || item._product.model_code
})

const summaryColor = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  if (!item) return '-'
  // 從 product.category_maps 找 type=5
  if (item._colorName) return item._colorName
  const cat5Map = (item._product?.category_maps || []).find((m) => m.category_type === 5)
  return cat5Map?.category5?.name || '-'
})

const summaryPurchaseNo = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  if (!item?._purchaseItemId) return '-'
  return item._purchaseNo || '-'
})

const canUnlinkPurchaseItem = computed(() => {
  if (activeItemIndex.value === null) return false
  return !!form.value.items[activeItemIndex.value]?._purchaseItemId
})

// 解除當前列與採購單的關聯。送出時 purchase_item_id=null,該採購單的未交量不會被扣;
// 使用情境:採購 37 但實進 35,使用者調整數量後解除關聯,讓原採購單未交另行處理(自行停交)
function unlinkActivePurchaseItem() {
  if (activeItemIndex.value === null) return
  const idx = activeItemIndex.value
  const items = [...form.value.items]
  const item = { ...items[idx] }
  if (!item._purchaseItemId) return
  item.purchase_item_id = null
  item._purchaseItemId = null
  item._selectId = null
  item._purchaseNo = ''
  items[idx] = item
  form.value.items = items
}

const summaryTotalQty = computed(() =>
  form.value.items.reduce((sum, item) => {
    const qty = item._sizeQty ? Object.values(item._sizeQty).reduce((s, q) => s + (q || 0), 0) : 0
    return sum + qty
  }, 0),
)

const summaryTotalAmount = computed(() =>
  form.value.items.reduce((sum, item) => {
    const qty = item._sizeQty ? Object.values(item._sizeQty).reduce((s, q) => s + (q || 0), 0) : 0
    return sum + qty * (item.purchase_price || 0)
  }, 0),
)

const discountedAmount = computed(() => {
  return (summaryTotalAmount.value * (form.value.discount_percent || 100)) / 100 - (form.value.discount_amount || 0)
})

const taxAmount = computed(() => {
  if (form.value.tax_mode === 1) return 0
  return Math.round((discountedAmount.value * (form.value.tax_rate || 0)) / 100)
})

// 自動同步稅金到 form
watch(taxAmount, (v) => {
  form.value.tax_amount = v
})

const totalWithTax = computed(() => discountedAmount.value + taxAmount.value)

// === 列印資料 ===
const printDocType = computed(() => (form.value.stock_mode === 1 ? '廠商進退貨(進貨)' : '廠商進退貨(退貨)'))

// 收集列印用的尺碼組(去重)
const printSizeGroups = computed(() => {
  const seen = new Map()
  for (const item of form.value.items) {
    if (!item.product_id || !item.size_group_id) continue
    const sg = (item._sizeGroups || []).find((g) => g.id === item.size_group_id)
    if (sg && !seen.has(sg.id)) {
      const labels = (item._sizeOptions || []).map((o) => o.code || o.label || '')
      seen.set(sg.id, { id: sg.id, code: sg.code || '', labels })
    }
  }
  return Array.from(seen.values())
})

const printMaxSizeCols = computed(() => printSizeGroups.value.reduce((max, sg) => Math.max(max, sg.labels.length), 0))

// 列印品項:purchase_price 視為未稅單價,應稅時換算含稅單價
const printItems = computed(() => {
  const rate = form.value.tax_rate || 0
  const isTaxInc = form.value.tax_mode === 1
  return form.value.items
    .filter((i) => i.product_id)
    .map((item) => {
      const sg = (item._sizeGroups || []).find((g) => g.id === item.size_group_id)
      const options = item._sizeOptions || []
      const sizeQties = new Array(printMaxSizeCols.value).fill(0)
      options.forEach((opt, i) => {
        sizeQties[i] = item._sizeQty?.[opt.id] || 0
      })
      const totalQty = sizeQties.reduce((s, q) => s + q, 0)
      const purchasePrice = item.purchase_price || 0
      const taxIncPrice = isTaxInc ? purchasePrice : Math.round(purchasePrice * (1 + rate / 100))
      const amount = isTaxInc ? purchasePrice * totalQty : Math.round(purchasePrice * totalQty * (1 + rate / 100))
      const cat5Map = (item._product?.category_maps || []).find((m) => m.category_type === 5)
      const colorName = item._colorName || cat5Map?.category5?.name || ''
      return {
        modelCode: item._product?.model_code || '',
        colorName,
        sizeGroupCode: sg?.code || '',
        sizeQties,
        qty: totalQty,
        advicePrice: item.advice_price || 0,
        unitPrice: taxIncPrice,
        amount,
      }
    })
})

const printTotalQty = computed(() => printItems.value.reduce((s, i) => s + i.qty, 0))
// 列印合計用整單算法(對齊畫面合計),確保與沖銷金額一致
const printTotalAmount = computed(() => totalWithTax.value)

// 分頁:對齊 shipments
const PRINT_ROWS_NORMAL = 21
const PRINT_ROWS_LAST = 19

function handlePrint() {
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

function buildPrintHtml() {
  const allItems = printItems.value
  const sizeGroups = printSizeGroups.value
  const maxCols = printMaxSizeCols.value

  const pages = []
  let offset = 0
  while (offset < allItems.length) {
    const remaining = allItems.length - offset
    if (remaining <= PRINT_ROWS_LAST) {
      pages.push(allItems.slice(offset))
      offset = allItems.length
    } else {
      pages.push(allItems.slice(offset, offset + PRINT_ROWS_NORMAL))
      offset += PRINT_ROWS_NORMAL
    }
  }
  if (!pages.length) pages.push([])
  const totalPages = pages.length

  const vend = printVendor.value
  const bc = printBranchCustomer.value
  const fillPerson = admins.value.find((a) => a.id === form.value.fill_person_id)
  const docType = printDocType.value

  function headerHtml(pageNum) {
    return buildStockPrintHeaderHtml({
      stockNo: printStockNo.value,
      stockDate: form.value.stock_date,
      vendor: vend,
      branchCustomer: bc,
      fillPerson,
      closeMonth: form.value.close_month,
      docType,
      pageNum,
      vendorStockNo: form.value.vendor_stock_no,
    })
  }

  function theadHtml() {
    let html = '<thead>'
    for (let gi = 0; gi < sizeGroups.length - 1; gi++) {
      const sg = sizeGroups[gi]
      html += '<tr>'
      if (gi === 0) {
        html += `<th rowspan="${sizeGroups.length - 1}" class="c-model">&nbsp;</th>`
        html += `<th rowspan="${sizeGroups.length - 1}" class="c-color">&nbsp;</th>`
      }
      html += `<th class="c-sg">${sg.code}</th>`
      for (let si = 0; si < maxCols; si++) html += `<th class="c-sz">${sg.labels[si] || ''}</th>`
      if (gi === 0) {
        const rs = sizeGroups.length - 1
        html += `<th rowspan="${rs}" class="c-num">&nbsp;</th><th rowspan="${rs}" class="c-num c-sell">&nbsp;</th><th rowspan="${rs}" class="c-num">&nbsp;</th><th rowspan="${rs}" class="c-total">&nbsp;</th>`
      }
      html += '</tr>'
    }
    const lastSg = sizeGroups[sizeGroups.length - 1] || { code: '', labels: [] }
    html += '<tr>'
    html += `<th class="c-model">型號</th>`
    html += `<th class="c-color">顏色</th>`
    html += `<th class="c-sg">${lastSg.code}</th>`
    for (let si = 0; si < maxCols; si++) html += `<th class="c-sz">${lastSg.labels[si] || ''}</th>`
    html += `<th class="c-num">數量</th><th class="c-num c-sell">建議售價</th><th class="c-num">進價</th><th class="c-total">合計</th>`
    html += '</tr></thead>'
    return html
  }

  function itemRowHtml(item) {
    let html = '<tr>'
    html += `<td class="c-model">${item.modelCode}</td>`
    html += `<td class="c-color">${item.colorName}</td>`
    html += `<td class="c-sg">${item.sizeGroupCode}</td>`
    for (let si = 0; si < maxCols; si++) html += `<td class="c-sz">${item.sizeQties[si] || ''}</td>`
    html += `<td class="c-num">${item.qty}</td>`
    html += `<td class="c-num c-sell">${item.advicePrice}</td>`
    html += `<td class="c-num">${item.unitPrice}</td>`
    html += `<td class="c-total">${item.amount}</td>`
    html += '</tr>'
    return html
  }

  function sigFooterHtml() {
    let html = '<table class="sig-table"><tr>'
    for (const f of ['收貨', '驗收', '主管', '廠商']) {
      html += `<td class="sig-label">${f}</td><td class="sig-space"></td>`
    }
    html += '</tr></table>'
    html += '<div class="note">備註: 進貨如有任何問題,請於3日內通知本公司,逾期恕不受理,謝謝!</div>'
    return html
  }

  let pagesHtml = ''
  for (let p = 0; p < totalPages; p++) {
    const pageItems = pages[p]
    const isLastPage = p === totalPages - 1

    pagesHtml += '<div class="page">'
    pagesHtml += headerHtml(p + 1)
    pagesHtml += `<div class="data-table-wrap"><table class="data-table">${theadHtml()}<tbody>`
    for (const item of pageItems) pagesHtml += itemRowHtml(item)
    pagesHtml += '</tbody></table>'
    if (isLastPage) {
      pagesHtml += `<div class="summary-line">
        <span>合計數量: <b>${printTotalQty.value}</b></span>
        <span>合計金額: <b>${printTotalAmount.value.toLocaleString()}</b></span>
      </div>`
    }
    pagesHtml += '</div>'
    pagesHtml += `<div class="page-footer">${sigFooterHtml()}</div>`
    pagesHtml += '</div>'
  }

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 8mm 8mm; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; padding: 0; color: #333; font-size: 16px; }

    .page {
      page-break-after: always; break-after: page;
      padding: 4mm 2mm;
      min-height: 281mm;
      display: flex;
      flex-direction: column;
    }
    .page:last-child { page-break-after: avoid; break-after: avoid; }
    .page-footer { margin-top: auto; padding-top: 8px; }

    .title { text-align: center; margin-bottom: 10px; }
    .company { font-size: 25px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 20px; font-weight: 600; margin-top: 4px; }

    .header-grid {
      display: grid; grid-template-columns: repeat(4, 1fr);
      font-size: 16px; padding-bottom: 12px; margin-bottom: 16px;
      border-bottom: 1px solid #333;
    }
    .header-grid > div { padding: 4px 2px; white-space: nowrap; overflow: hidden; }

    .data-table { width: 100%; table-layout: fixed; border-collapse: collapse; border: 1px solid #555; font-size: 15px; }
    .data-table th,
    .data-table td {
      border: 1px solid #555;
      padding: 6px 3px;
      text-align: center !important;
      line-height: 1.3;
      overflow: hidden;
    }
    .data-table th { background: #eee; font-weight: 600; white-space: nowrap; }
    .data-table thead { display: table-header-group; }

    .data-table .c-model { width: 88px; white-space: nowrap; }
    .data-table .c-color { width: 46px; font-size: 13px; white-space: nowrap; }
    .data-table .c-sg { width: 24px; }
    .data-table .c-sz { width: 24px; font-size: 13px; }
    .data-table .c-num { width: 34px; white-space: nowrap; }
    .data-table .c-sell { width: 60px; font-size: 13px; white-space: nowrap; }
    .data-table .c-total { width: 52px; white-space: nowrap; }

    .summary-line {
      display: flex; justify-content: flex-end; gap: 40px;
      font-size: 18px; font-weight: 600; padding: 6px 0;
      border-top: 1px solid #333; margin-top: -1px;
    }

    .sig-table { width: 100%; border-collapse: collapse; border: 1px solid #333; margin-top: 6px; }
    .sig-table td { border: 1px solid #333; height: 44px; }
    .sig-label { width: 50px; text-align: center; font-weight: 600; font-size: 18px; letter-spacing: 2px; vertical-align: middle; }
    .sig-space { }

    .note { font-size: 15px; font-weight: 600; color: #333; margin-top: 4px; }
  </style></head><body>${pagesHtml}</body></html>`
}
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">廠商進貨作業</h2>
      <div class="flex gap-2">
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>鍵盤輸入進貨
        </el-button>
        <el-button type="warning" @click="showBarcodeDialog = true">
          <el-icon><Camera /></el-icon>條碼輸入進貨
        </el-button>
      </div>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap gap-3">
        <el-input v-model="search" placeholder="搜尋進貨單號..." clearable :disabled="loading" style="width: 220px" @keydown.enter.prevent="doSearch">
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-input
          v-model="filterDateFrom"
          placeholder="起始日期 YYYYMMDD"
          clearable
          :disabled="loading"
          style="width: 180px"
          @keydown.enter.prevent="doSearch"
        />
        <el-input
          v-model="filterDateTo"
          placeholder="結束日期 YYYYMMDD"
          clearable
          :disabled="loading"
          style="width: 180px"
          @keydown.enter.prevent="doSearch"
        />
        <el-select v-model="filterCustomerId" placeholder="庫點" clearable :disabled="loading" style="width: 160px" v-bind="customersBind">
          <el-option v-for="c in branchCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
        </el-select>
        <el-select
          v-model="filterVendorId"
          placeholder="廠商"
          clearable
          filterable
          :filter-method="vendorFilterMethod"
          @visible-change="onVendorVisibleChange"
          :disabled="loading"
          style="width: 200px"
          v-bind="vendorsBind"
        >
          <el-option v-for="v in displayedVendors" :key="v.id" :label="`${v.code} ${v.name}`" :value="v.id" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>

      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="stock_no" label="進貨單號" width="200" sortable />
        <el-table-column label="進貨日期" width="120" sortable prop="stock_date">
          <template #default="{ row }">{{ row.stock_date }}</template>
        </el-table-column>
        <el-table-column label="進貨庫點" width="200">
          <template #default="{ row }">{{ row.customer ? `${row.customer.code} ${row.customer.name}` : '' }}</template>
        </el-table-column>
        <el-table-column label="廠商代號" width="100">
          <template #default="{ row }">{{ row.vendor?.code || '' }}</template>
        </el-table-column>
        <el-table-column label="廠商名稱" min-width="120">
          <template #default="{ row }">{{ row.vendor?.name || '' }}</template>
        </el-table-column>
        <el-table-column label="輸入方式" width="100">
          <template #default="{ row }">{{ row.input_mode === 2 ? '條碼' : '鍵盤' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="200">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-button class="btn-danger" @click="handleDelete(row)">刪除</el-button>
          </template>
        </el-table-column>
      </el-table>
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
    <el-dialog
      v-model="showDialog"
      top="1vh"
      :close-on-click-modal="false"
      class="crud-dialog stock-dialog"
      :destroy-on-close="true"
      @open="onDialogOpen"
    >
      <template #header>
        <div style="display: flex; align-items: center; gap: 16px">
          <span>{{ dialogTitle }}</span>
          <span v-if="editingId" class="font-600" style="color: var(--el-color-primary)">{{ items.find((i) => i.id === editingId)?.stock_no }}</span>
        </div>
      </template>
      <!-- :key 綁 editingId:上/下筆切換時整個 form remount,等同視窗關閉重開的乾淨狀態 -->
      <el-form
        v-enter-next
        v-loading="dialogLoading || submitting"
        ref="formRef"
        :key="editingId || 'new'"
        :model="form"
        :rules="rules"
        label-width="125px"
        size="large"
      >
        <div class="form-grid-3">
          <el-form-item label="異動代碼">
            <el-radio-group v-model="form.stock_mode">
              <el-radio :value="1">進貨</el-radio>
              <el-radio :value="2">退貨</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="交易方式">
            <el-radio-group v-model="form.deal_mode">
              <el-radio :value="1">買斷</el-radio>
              <el-radio :value="2">寄賣</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="結帳月份">
            <el-input v-model="form.close_month" placeholder="YYYYMM" style="width: 140px" />
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="進貨日期" prop="stock_date">
            <el-input v-model="form.stock_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="進貨庫點" prop="customer_id">
            <el-tooltip v-if="editingId && !canChangeParty" content="本單已對帳付款或已關聯採購單，無法更換進貨庫點" placement="top">
              <el-input :model-value="editingCustomerLabel" disabled />
            </el-tooltip>
            <el-select
              v-else
              :model-value="form.customer_id"
              placeholder="請選擇"
              clearable
              filterable
              :filter-method="branchFilterMethod"
              @visible-change="onBranchVisibleChange"
              v-bind="customersBind"
              @change="onCustomerChange"
            >
              <el-option v-for="c in displayedBranchCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="業務助理">
            <el-select v-model="form.fill_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="廠商" prop="vendor_id">
            <el-tooltip v-if="editingId && !canChangeParty" content="本單已對帳付款或已關聯採購單，無法更換廠商" placement="top">
              <el-input :model-value="editingVendorLabel" disabled />
            </el-tooltip>
            <el-select
              v-else
              :model-value="form.vendor_id"
              filterable
              :filter-method="vendorFilterMethod"
              @visible-change="onVendorVisibleChange"
              placeholder="搜尋廠商"
              clearable
              v-bind="vendorsBind"
              @change="onVendorChange"
            >
              <el-option v-for="v in displayedVendors" :key="v.id" :label="`${v.code} ${v.name}`" :value="v.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="廠商單號">
            <el-input v-model="form.vendor_stock_no" placeholder="" clearable />
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="備註" style="grid-column: span 3">
            <el-input v-model="form.remark" type="textarea" :rows="1" />
          </el-form-item>
        </div>

        <!-- 進貨明細 -->
        <div class="section-title">進貨明細</div>
        <SizeQtyTable v-model="form.items" v-model:active-index="activeItemIndex" type="stock" :vendor-id="form.vendor_id" :currencies="currencies" />

        <!-- 底部摘要 (4 欄 grid，對照舊系統佈局) -->
        <div class="stock-footer">
          <!-- Row 1 -->
          <div class="footer-cell">
            品名規格: <b>{{ summaryNameSpec || '-' }}</b>
          </div>
          <div class="footer-cell">
            商品顏色: <b>{{ summaryColor || '-' }}</b>
          </div>
          <div class="footer-cell">
            合計數量: <b>{{ summaryTotalQty }}</b>
          </div>
          <div class="footer-cell">
            累計金額: <b>{{ summaryTotalAmount.toFixed(0) }}</b>
          </div>
          <!-- Row 2 -->
          <div class="footer-cell">
            <el-radio-group v-model="form.tax_mode" size="small">
              <el-radio :value="1">含稅</el-radio>
              <el-radio :value="2">應稅</el-radio>
            </el-radio-group>
          </div>
          <div class="footer-cell">
            折扣%數: <el-input-number v-model="form.discount_percent" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
          </div>
          <div class="footer-cell">
            稅金%數: <el-input-number v-model="form.tax_rate" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
          </div>
          <div class="footer-cell">
            合計金額: <b>{{ totalWithTax.toFixed(0) }}</b>
          </div>
          <!-- Row 3 -->
          <div class="footer-cell">發票日期: <el-input v-model="form.invoice_date" placeholder="YYYYMMDD" style="width: 120px" size="small" /></div>
          <div class="footer-cell">折扣金額: <el-input-number v-model="form.discount_amount" :min="0" size="small" style="width: 100px" /></div>
          <div class="footer-cell">稅金金額: <el-input-number v-model="form.tax_amount" :min="0" size="small" style="width: 100px" /></div>
          <div class="footer-cell">發票金額: <el-input-number v-model="form.invoice_amount" :min="0" size="small" style="width: 100px" /></div>
          <!-- Row 4 -->
          <div class="footer-cell">
            採購單號: <b>{{ summaryPurchaseNo }}</b>
            <el-button
              v-if="canUnlinkPurchaseItem"
              type="warning"
              size="small"
              plain
              style="margin-left: 8px"
              title="解除此列與採購單的關聯,送出後不會扣此採購單的未交量"
              @click="unlinkActivePurchaseItem"
            >
              解除關聯
            </el-button>
          </div>
          <div class="footer-cell"></div>
          <div class="footer-cell">沖銷金額: <el-input-number v-model="form.charge_amount" :min="0" size="small" style="width: 100px" /></div>
          <div class="footer-cell">發票號碼: <el-input v-model="form.invoice_no" style="width: 120px" size="small" /></div>
        </div>
      </el-form>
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
            <el-button
              v-if="editingId"
              type="warning"
              :loading="submitting"
              @click="isFormDirty ? submitForm({ printAfter: true }) : handlePrint()"
              >{{ isFormDirty ? '儲存並列印' : '列印' }}</el-button
            >
            <el-button @click="showDialog = false">取消</el-button>
            <el-button v-if="!editingId" :loading="submitting" @click="submitForm({ continueMode: true })">儲存並繼續</el-button>
            <el-button type="primary" :loading="submitting" @click="submitForm()">確認</el-button>
          </div>
        </div>
      </template>
    </el-dialog>

    <!-- 條碼輸入進貨 — 已抽到獨立元件 BarcodeStockDialog.vue -->
    <BarcodeStockDialog
      v-model:show="showBarcodeDialog"
      :customers="branchCustomers"
      :vendors="vendors"
      :admins="admins"
      :currencies="currencies"
      :auth-user-id="authStore.user?.id"
      :load-options="loadOptions"
      @created="fetchData"
    />
  </div>
</template>

<style scoped>
.stock-footer {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  gap: 0;
  border: 1px solid #dcdfe6;
  font-size: 17px;
  margin-top: 8px;
}
.footer-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border: 1px solid #ebeef5;
  white-space: nowrap;
  min-height: 32px;
}
</style>

<style>
/* 進貨單 dialog (鍵盤輸入) 需要更大寬度;.barcode-stock-dialog 規則已搬到 BarcodeStockDialog.vue */
.stock-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
}
</style>
