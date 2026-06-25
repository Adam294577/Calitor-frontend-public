<script setup>
import { getShipments, getShipment, createShipment, updateShipment, deleteShipment } from '@/api/shipment'
import { today } from '@/utils/date'
import { sortItemsByModelCode } from '@/utils/modelCodeSort'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useRowNavigator } from '@/hooks/useRowNavigator'
import { useAuthStore } from '@/stores/useAuthStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { calcCloseMonth } from '@/utils/closeMonth'
import {
  priceWithTax,
  rowAmountNoTax,
  rowAmountTaxIncl,
  groupTotalQty,
  groupTotalAmount,
  groupTaxAmount,
  groupAutoDiscountAmount,
  groupTotalWithTax,
} from '@/utils/shipmentMath'
import SizeQtyTable from '@/components/SizeQtyTable.vue'
import BarcodeShipmentDialog from '@/components/BarcodeShipmentDialog.vue'
import { buildPrintHeaderHtml } from '@/pages/shipmentPrintHeader.js'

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
const filterShipmentMode = ref(null)

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)
const admins = computed(() => optionsStore.admins)

// 庫點：只顯示有 branch_code 的客戶
const branchCustomers = computed(() => customers.value.filter((c) => c.branch_code))

// 客戶下拉:code 前綴優先,輸入 90 時 9005/9021 排在 1906/1907 前
const { displayed: displayedCustomers, filterMethod: customerFilterMethod, onVisibleChange: onCustomerVisibleChange } = useCodeQueryFilter(customers)
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchCustomers)

async function loadOptions() {
  try {
    await optionsStore.load()
  } catch {}
}

// === 列表查詢 ===
async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    const params = { page: currentPage.value, page_size: pageSize.value }
    if (search.value) params.search = search.value
    if (filterCustomerId.value) params.customer_id = filterCustomerId.value
    if (filterDateFrom.value) params.date_from = filterDateFrom.value
    if (filterDateTo.value) params.date_to = filterDateTo.value
    if (filterShipmentMode.value !== null && filterShipmentMode.value !== '') params.shipment_mode = filterShipmentMode.value
    const res = await getShipments(params)
    items.value = res.Data || []
    total.value = res.Total || 0
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入出貨單失敗')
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
  filterCustomerId.value = null
  filterDateFrom.value = ''
  filterDateTo.value = today()
  filterShipmentMode.value = null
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
const orderNoMap = ref({})
const baseOutstanding = ref(0)
const baseCreditLimit = ref(0)
const printCustomer = ref({}) // 列印用完整客戶資料（含 phone/address）
// 列印用出貨單號:獨立 ref,從 detail API 載入,不依賴 items.value(避免 list filter 排除目標筆時印出空白)
const printShipmentNo = ref('')

useDialogBodyLock(showDialog)

const { hasPrev, hasNext, goPrev, goNext } = useRowNavigator({
  items,
  editingId,
  openEdit: (row) => openEdit(row),
})

// 編輯模式下「儲存後不關閉」勾選狀態,預設打勾
const keepOpenAfterSave = ref(true)

const emptyForm = () => ({
  shipment_date: today(),
  customer_id: null,
  shipment_mode: 3,
  deal_mode: 1,
  ship_store: '',
  fill_person_id: authStore.user?.id || null,
  salesman_id: null,
  close_month: calcCloseMonth(today()),
  remark: '',
  tax_mode: 2,
  tax_rate: 5,
  tax_amount: 0,
  discount_percent: 100,
  discount_amount: 0,
  invoice_date: today(),
  invoice_no: '',
  invoice_amount: 0,
  charge_amount: 0,
  client_good_id: '',
  items: [],
})

const form = ref(emptyForm())

// === Dirty 追蹤 ===
// 編輯狀態下 form 任何欄位變更 → dirty=true → 列印按鈕變「儲存並列印」,
// 強制先 save 再列印,避免列印結果與 DB 不一致(改了未存就列印再取消)
const SNAPSHOT_EXCLUDE = new Set(['_product', '_sizeOptions', '_sizeGroups', '_stockMap', '_historyQtyMap'])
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

// 入帳月份由前端 env VITE_CLOSE_MONTH_DAY 決定結帳日,預設 26;統一邏輯見 @/utils/closeMonth
watch(
  () => form.value.shipment_date,
  (date) => {
    if (!editingId.value) {
      const cm = calcCloseMonth(date)
      if (cm) form.value.close_month = cm
    }
  },
)

// 編輯模式下，是否允許切換客戶／出貨庫點（後端依本單是否已對帳收款判斷）
const canChangeCustomer = ref(true)

// 切換客戶時更新 salesman / 折扣 / 稅金模式（明細沿用，由使用者自行確認是否需要調整）
function onCustomerChange(val) {
  form.value.customer_id = val
  if (!val) {
    form.value.salesman_id = null
    return
  }
  const c = customers.value.find((x) => x.id === val)
  form.value.salesman_id = c?.salesman_id ?? null
  form.value.discount_percent = c?.discount ?? 100
  form.value.tax_mode = c?.tax_mode ?? 2
  form.value.tax_rate = c?.tax_rate ?? 5
}

const rules = {
  shipment_date: [{ required: true, message: '請選擇日期', trigger: 'blur' }],
  customer_id: [{ required: true, message: '請選擇客戶', trigger: 'change' }],
  ship_store: [{ required: true, message: '請選擇出貨庫點', trigger: 'change' }],
}

const editingCustomerLabel = ref('')

async function openCreate({ keepDialogOpen = false } = {}) {
  if (dialogLoading.value) return
  dialogTitle.value = '新增出貨單'
  editingId.value = null
  form.value = emptyForm()
  editingCustomerLabel.value = ''
  canChangeCustomer.value = true
  orderNoMap.value = {}
  baseOutstanding.value = 0
  baseCreditLimit.value = 0
  activeItemIndex.value = null
  printShipmentNo.value = ''
  printCustomer.value = {}
  if (!keepDialogOpen) showDialog.value = true
  dialogLoading.value = true
  try {
    // 連續新增時 dialog 不關,options 已載過,不重抓
    if (!keepDialogOpen) await loadOptions()
    const branch01 = branchCustomers.value.find((c) => c.code === '01')
    if (branch01) form.value.ship_store = branch01.branch_code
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
  dialogTitle.value = '修改出貨單'
  editingId.value = row.id
  form.value = emptyForm()
  activeItemIndex.value = null // 上/下筆切換時也要清,避免父層持有上一筆的選中索引
  initialFormSnapshot.value = '' // 清掉上次的快照,避免 loading 期間誤判 dirty 讓按鈕閃爍
  showDialog.value = true
  dialogLoading.value = true
  try {
    const [, res] = await Promise.all([loadOptions(), getShipment(row.id)])
    const data = res.Data
    const d = data.shipment
    const cust = d.customer || row.customer
    editingCustomerLabel.value = cust ? `${cust.code} ${cust.name}` : `客戶 #${d.customer_id}`
    canChangeCustomer.value = data.can_change_customer !== false
    orderNoMap.value = data.order_no_map || {}
    printCustomer.value = d.customer || {}
    printShipmentNo.value = d.shipment_no || ''
    form.value = {
      shipment_date: d.shipment_date,
      customer_id: d.customer_id,
      shipment_mode: d.shipment_mode,
      deal_mode: d.deal_mode,
      ship_store: d.ship_store || '',
      fill_person_id: d.fill_person_id,
      salesman_id: d.salesman_id,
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
      client_good_id: d.client_good_id || '',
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

        // 取商品顏色（與 stocks.vue 進貨單載入相同）
        const cat5Map = (item.product?.category_maps || []).find((m) => m.category_type === 5)
        const colorName = cat5Map?.category5?.name || ''

        return {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          order_item_id: item.order_item_id,
          item_order: item.item_order,
          sell_price: item.sell_price,
          discount: item.discount,
          ship_price: item.ship_price,
          non_tax_price: item.non_tax_price,
          ship_cost: item.ship_cost,
          supplement: item.supplement || 0,
          sizes: options.map((o) => ({ size_option_id: o.id, qty: sizeQty[o.id] || 0 })),
          _sizeOptions: options,
          _sizeGroups: groups,
          _product: item.product,
          _sizeQty: sizeQty,
          _orderItemId: item.order_item_id,
          _selectId: item.order_item_id ? `oi-${item.order_item_id}` : null,
          _orderNo: item.order_item_id ? orderNoMap.value[item.order_item_id] || '' : '',
          _colorName: colorName,
        }
      }),
    }
    // 舊資料的 item_order 可能不是自然序,開啟視窗時也排一次,
    // 讓畫面立刻顯示與報表/列印一致的順序。
    form.value.items = sortItemsByModelCode(form.value.items)
  } catch (err) {
    ElMessage.error('載入出貨單失敗')
    showDialog.value = false
  } finally {
    dialogLoading.value = false
  }
  // 等 watch(taxAmount/discountAmount) 自動同步完成後再拍快照,確保未改動 → dirty=false
  await nextTick()
  snapshotForm()
}

function onDialogOpen() {
  nextTick(() => formRef.value?.clearValidate())
}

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
        order_item_id: item.order_item_id || null,
        item_order: idx,
        sell_price: item.sell_price,
        discount: item.discount,
        ship_price: item.ship_price,
        non_tax_price: item.non_tax_price,
        ship_cost: item.ship_cost,
        supplement: item.supplement,
        sizes: (item.sizes || []).filter((s) => s.qty > 0),
      })),
  }

  submitting.value = true
  try {
    if (editingId.value) {
      await updateShipment(editingId.value, payload)
      ElMessage.success('更新成功')
    } else {
      await createShipment(payload)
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
      if (editingId.value) fetchData()
    }
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  } finally {
    submitting.value = false
  }
}

async function handleDelete(row) {
  await ElMessageBox.confirm(`確定要刪除出貨單「${row.shipment_no}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteShipment(row.id)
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

const summaryOrderNo = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  if (!item?._orderItemId) return '-'
  // 優先從 item 上存的 _orderNo 取，其次從 orderNoMap 查
  return item._orderNo || orderNoMap.value[item._orderItemId] || '-'
})

const canUnlinkOrderItem = computed(() => {
  if (activeItemIndex.value === null) return false
  return !!form.value.items[activeItemIndex.value]?._orderItemId
})

// 解除當前列與訂貨單的關聯。送出時 order_item_id=null,該訂貨單的未交量不會被扣;
// 使用情境:訂貨 37 但實出 35,使用者調整數量後解除關聯,讓原訂貨單未交另行處理(自行停交)
function unlinkActiveOrderItem() {
  if (activeItemIndex.value === null) return
  const idx = activeItemIndex.value
  const items = [...form.value.items]
  const item = { ...items[idx] }
  if (!item._orderItemId) return
  item.order_item_id = null
  item._orderItemId = null
  item._selectId = null
  item._orderNo = ''
  items[idx] = item
  form.value.items = items
}

const summaryClientGoodID = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  return item?.client_good_id || item?._product?.client_good_id || '-'
})

const summaryTotalQty = computed(() =>
  form.value.items.reduce((sum, item) => {
    const qty = item._sizeQty ? Object.values(item._sizeQty).reduce((s, q) => s + (q || 0), 0) : 0
    return sum + qty
  }, 0),
)

// 累計金額（未稅合計）：ship_price 一律視為未稅單價
const summaryTotalAmount = computed(() =>
  form.value.items.reduce((sum, item) => {
    const qty = item._sizeQty ? Object.values(item._sizeQty).reduce((s, q) => s + (q || 0), 0) : 0
    return sum + qty * (item.ship_price || 0)
  }, 0),
)

// 稅金金額：含稅 → 0；應稅 → 未稅合計 × 稅率
const taxAmount = computed(() => {
  if (form.value.tax_mode === 1) return 0
  return Math.round((summaryTotalAmount.value * (form.value.tax_rate || 0)) / 100)
})

// 自動同步稅金到 form
watch(taxAmount, (v) => {
  form.value.tax_amount = v
})

// 折扣前合計（含稅）：折扣%數的計算基準
const subtotalWithTax = computed(() => summaryTotalAmount.value + taxAmount.value)

// 折扣金額：以折扣前合計為基準，折扣%數為主自動算整數
const discountAmount = computed(() => {
  const pct = form.value.discount_percent
  if (pct == null) return 0
  return Math.round((subtotalWithTax.value * (100 - pct)) / 100)
})
watch(discountAmount, (v) => {
  form.value.discount_amount = v
})

// 合計金額（沖銷金額）= 折扣前合計 - 折扣金額
const totalWithTax = computed(() => subtotalWithTax.value - (form.value.discount_amount || 0))

// === 列印資料 ===
const printDocType = computed(() => {
  return form.value.shipment_mode === 3 ? '出貨單(出貨)' : '出貨單(退貨)'
})

// 收集列印用的尺碼組（去重）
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

// 最大尺碼欄數
const printMaxSizeCols = computed(() => {
  return printSizeGroups.value.reduce((max, sg) => Math.max(max, sg.labels.length), 0)
})

// 列印品項（含稅單價）
const printItems = computed(() => {
  const rate = form.value.tax_rate || 0
  // 含稅模式無另列稅金,印出的單價=ship_price;應稅則需 ×(1+rate)
  const isTaxInc = form.value.tax_mode === 1
  const mapped = form.value.items
    .filter((i) => i.product_id)
    .map((item) => {
      const sg = (item._sizeGroups || []).find((g) => g.id === item.size_group_id)
      const options = item._sizeOptions || []

      const sizeQties = new Array(printMaxSizeCols.value).fill(0)
      options.forEach((opt, i) => {
        sizeQties[i] = item._sizeQty?.[opt.id] || 0
      })

      const totalQty = sizeQties.reduce((s, q) => s + q, 0)
      const shipPrice = item.ship_price || 0
      const taxIncPrice = isTaxInc ? shipPrice : Math.round(shipPrice * (1 + rate / 100))
      const amount = isTaxInc ? shipPrice * totalQty : Math.round(shipPrice * totalQty * (1 + rate / 100))

      // 與 stocks.vue summaryColor：先 _colorName，再 category_maps type=5
      const cat5Map = (item._product?.category_maps || []).find((m) => m.category_type === 5)
      const colorName = item._colorName || cat5Map?.category5?.name || ''

      return {
        billingBrand: item._product?.billing_brand || '',
        modelCode: item._product?.model_code || '',
        colorName,
        sizeGroupCode: sg?.code || '',
        sizeQties,
        qty: totalQty,
        sellPrice: item.sell_price || 0,
        unitPrice: taxIncPrice,
        amount,
      }
    })
  // 按對帳品牌排序，同品牌內維持原順序
  return mapped.sort((a, b) => a.billingBrand.localeCompare(b.billingBrand, 'zh-TW'))
})

const printTotalQty = computed(() => printItems.value.reduce((s, i) => s + i.qty, 0))
// 列印合計金額：用系統同樣的算法（總額計稅），確保與合計金額/沖銷金額一致
const printTotalAmount = computed(() => totalWithTax.value)

// 分頁：每頁最多 30 筆
const PRINT_ROWS_NORMAL = 21 // 一般頁面（有簽名欄，無合計）
const PRINT_ROWS_LAST = 19 // 最後一頁（有簽名欄 + 合計）

// 產生列印 HTML（獨立文件，用 iframe 列印）
function buildPrintHtml() {
  const allItems = printItems.value
  const sizeGroups = printSizeGroups.value
  const maxCols = printMaxSizeCols.value

  // 分頁：先預留最後一頁的空間，其餘塞滿
  const pages = []
  let offset = 0
  while (offset < allItems.length) {
    const remaining = allItems.length - offset
    // 如果剩餘筆數能塞進最後一頁，就作為最後一頁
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

  // 表頭欄位
  const cust = printCustomer.value
  const bc = branchCustomers.value.find((c) => c.branch_code === form.value.ship_store)
  const admin = admins.value.find((a) => a.id === form.value.fill_person_id)
  const salesman = admins.value.find((a) => a.id === form.value.salesman_id)
  const docType = form.value.shipment_mode === 3 ? '出貨單(出貨)' : '出貨單(退貨)'

  function headerHtml(pageNum) {
    return buildPrintHeaderHtml({
      shipmentNo: printShipmentNo.value,
      shipmentDate: form.value.shipment_date,
      customer: cust,
      branchCustomer: bc,
      admin,
      salesman,
      closeMonth: form.value.close_month,
      docType,
      pageNum,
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
    html += `<th class="c-num">數量</th><th class="c-num c-sell">建議售價</th><th class="c-num">批價</th><th class="c-total">合計</th>`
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
    html += `<td class="c-num c-sell">${item.sellPrice}</td>`
    html += `<td class="c-num">${item.unitPrice}</td>`
    html += `<td class="c-total">${item.amount}</td>`
    html += '</tr>'
    return html
  }

  function sigFooterHtml() {
    let html = '<table class="sig-table"><tr>'
    for (const f of ['主管', '司機', '實際', '客戶']) {
      html += `<td class="sig-label">${f}</td><td class="sig-space"></td>`
    }
    html += '</tr></table>'
    html += '<div class="note">備註: 貨到後如有任何問題，請於3日內通知本公司，逾期恕不受理，謝謝！</div>'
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
    // 合計緊接在表格下方（只有最後一頁）
    if (isLastPage) {
      pagesHtml += `<div class="summary-line">
        <span>合計數量: <b>${printTotalQty.value}</b></span>
        <span>合計金額: <b>${printTotalAmount.value.toLocaleString()}</b></span>
      </div>`
    }
    pagesHtml += '</div>'
    // 簽名欄固定在頁面底部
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

    /* 標題 */
    .title { text-align: center; margin-bottom: 10px; }
    .company { font-size: 25px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 20px; font-weight: 600; margin-top: 4px; }

    /* 表頭資訊 */
    .header-grid {
      display: grid; grid-template-columns: repeat(4, 1fr);
      font-size: 16px; padding-bottom: 12px; margin-bottom: 16px;
      border-bottom: 1px solid #333;
    }
    .header-grid > div { padding: 4px 2px; white-space: nowrap; overflow: hidden; }

    /* 資料表格（僅表格內置中；上方表頭區維持預設對齊） */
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

    /* table-layout:fixed 下,寬度只看 width(不受內容長度影響),所有欄位都明確設定 */
    .data-table .c-model { width: 88px; white-space: nowrap; }
    .data-table .c-color { width: 46px; font-size: 13px; white-space: nowrap; }
    .data-table .c-sg { width: 24px; }
    .data-table .c-sz { width: 24px; font-size: 13px; }
    .data-table .c-num { width: 34px; white-space: nowrap; }
    .data-table .c-sell { width: 60px; font-size: 13px; white-space: nowrap; }
    .data-table .c-total { width: 52px; white-space: nowrap; }

    /* 合計 */
    .summary-line {
      display: flex; justify-content: flex-end; gap: 40px;
      font-size: 18px; font-weight: 600; padding: 6px 0;
      border-top: 1px solid #333; margin-top: -1px;
    }

    /* 簽名欄 */
    .sig-table { width: 100%; border-collapse: collapse; border: 1px solid #333; margin-top: 6px; }
    .sig-table td { border: 1px solid #333; height: 44px; }
    .sig-label { width: 50px; text-align: center; font-weight: 600; font-size: 18px; letter-spacing: 2px; vertical-align: middle; }
    .sig-space { }

    /* 備註 */
    .note { font-size: 15px; font-weight: 600; color: #333; margin-top: 4px; }
  </style></head><body>${pagesHtml}</body></html>`
}

// === 條碼匯入出貨 ===
// 整段 (state / handlers / dialog template) 已抽到 @/components/BarcodeShipmentDialog.vue
// 此處只留 v-model:show 的 ref 與「條碼輸入出貨」按鈕
const showBarcodeDialog = ref(false)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">客戶出貨作業</h2>
      <div class="flex gap-2">
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>鍵盤輸入出貨
        </el-button>
        <el-button type="warning" @click="showBarcodeDialog = true">
          <el-icon><Camera /></el-icon>條碼輸入出貨
        </el-button>
      </div>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap gap-3">
        <el-input v-model="search" placeholder="搜尋出貨單號..." clearable :disabled="loading" style="width: 240px" @keydown.enter.prevent="doSearch">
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
        <el-select
          v-model="filterCustomerId"
          placeholder="客戶"
          clearable
          filterable
          :filter-method="customerFilterMethod"
          @visible-change="onCustomerVisibleChange"
          :disabled="loading"
          style="width: 200px"
          v-bind="customersBind"
        >
          <el-option v-for="c in displayedCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
        </el-select>
        <el-select v-model="filterShipmentMode" placeholder="異動代碼" clearable :disabled="loading" style="width: 140px">
          <el-option :value="3" label="出貨" />
          <el-option :value="4" label="退貨" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>

      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="shipment_no" label="出貨單號" width="180" sortable />
        <el-table-column label="出貨日期" width="150" sortable prop="shipment_date">
          <template #default="{ row }">{{ row.shipment_date }}</template>
        </el-table-column>
        <el-table-column label="客戶" min-width="200">
          <template #default="{ row }">{{ row.customer ? `${row.customer.code} ${row.customer.name}` : '' }}</template>
        </el-table-column>
        <el-table-column label="異動" width="100">
          <template #default="{ row }">{{ row.shipment_mode === 3 ? '出貨' : row.shipment_mode === 4 ? '退貨' : '' }}</template>
        </el-table-column>
        <el-table-column label="輸入方式" width="125">
          <template #default="{ row }">{{ row.input_mode === 2 ? '條碼' : '鍵盤' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="250">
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
      class="crud-dialog shipment-dialog"
      :destroy-on-close="true"
      @open="onDialogOpen"
    >
      <template #header>
        <div style="display: flex; align-items: center; gap: 16px">
          <span>{{ dialogTitle }}</span>
          <span v-if="editingId" class="font-600" style="color: var(--el-color-primary)">{{ printShipmentNo }}</span>
        </div>
      </template>
      <!-- :key 綁 editingId:上/下筆切換時整個 form(含 SizeQtyTable)remount,等同視窗關閉重開的乾淨狀態
           — 清掉商品列的編輯/active 狀態與表單 validation 殘留 -->
      <el-form
        v-enter-next
        v-loading="dialogLoading || submitting"
        ref="formRef"
        :key="editingId || 'new'"
        :model="form"
        :rules="rules"
        label-width="138px"
        size="large"
      >
        <!-- Row 1: 出貨日期, 業務人員, 交易方式 -->
        <div class="form-grid-3">
          <el-form-item label="出貨日期" prop="shipment_date">
            <el-input v-model="form.shipment_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="業務人員">
            <el-select v-model="form.salesman_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="交易方式">
            <el-radio-group v-model="form.deal_mode">
              <el-radio :value="1">買斷</el-radio>
              <el-radio :value="2">寄賣</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>
        <!-- Row 2: 客戶, 業務助理, 異動代碼 -->
        <div class="form-grid-3">
          <el-form-item label="客戶" prop="customer_id">
            <el-tooltip v-if="editingId && !canChangeCustomer" content="本單已對帳收款或已關聯訂貨單，無法更換客戶" placement="top">
              <el-input :model-value="editingCustomerLabel" disabled />
            </el-tooltip>
            <el-select
              v-else
              :model-value="form.customer_id"
              placeholder="請選擇"
              clearable
              filterable
              :filter-method="customerFilterMethod"
              @visible-change="onCustomerVisibleChange"
              v-bind="customersBind"
              @change="onCustomerChange"
            >
              <el-option v-for="c in displayedCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="業務助理">
            <el-select v-model="form.fill_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="異動代碼">
            <el-radio-group v-model="form.shipment_mode">
              <el-radio :value="3">出貨</el-radio>
              <el-radio :value="4">退貨</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>
        <!-- Row 3: 入帳月份, 出貨庫點, 備註 -->
        <div class="form-grid-3">
          <el-form-item label="入帳月份">
            <el-input v-model="form.close_month" placeholder="YYYYMM" style="width: 140px" />
          </el-form-item>
          <el-form-item label="出貨庫點" prop="ship_store">
            <el-select
              v-model="form.ship_store"
              placeholder="請選擇"
              clearable
              filterable
              :filter-method="branchFilterMethod"
              @visible-change="onBranchVisibleChange"
              v-bind="customersBind"
            >
              <el-option v-for="c in displayedBranchCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.branch_code" />
            </el-select>
          </el-form-item>
          <el-form-item label="備註">
            <el-input v-model="form.remark" type="textarea" :rows="1" />
          </el-form-item>
        </div>

        <!-- 出貨明細 -->
        <div class="section-title">出貨明細</div>
        <SizeQtyTable
          v-model="form.items"
          v-model:active-index="activeItemIndex"
          type="shipment"
          :customer-id="form.customer_id"
          :ship-store="form.ship_store"
          :tax-rate="form.tax_rate"
          :tax-mode="form.tax_mode"
          :shipment-mode="form.shipment_mode"
          :exclude-shipment-id="editingId || 0"
        />

        <!-- 底部摘要 (4 欄 grid，比照舊系統佈局) -->
        <div class="shipment-footer">
          <!-- Row 1 -->
          <div class="footer-cell">
            品名規格: <b>{{ summaryNameSpec }}</b>
          </div>
          <div class="footer-cell">
            訂貨單號: <b>{{ summaryOrderNo }}</b>
            <el-button
              v-if="canUnlinkOrderItem"
              type="warning"
              size="small"
              plain
              style="margin-left: 8px"
              title="解除此列與訂貨單的關聯,送出後不會扣此訂貨單的未交量"
              @click="unlinkActiveOrderItem"
            >
              解除關聯
            </el-button>
          </div>
          <div class="footer-cell">
            合計數量: <b>{{ summaryTotalQty }}</b>
          </div>
          <div class="footer-cell">
            累計金額: <b>{{ summaryTotalAmount }}</b>
          </div>
          <!-- Row 2: 客戶貨號 | 含稅/應稅 -->
          <div class="footer-cell">客戶貨號: <el-input v-model="form.client_good_id" style="width: 160px" size="small" /></div>
          <div class="footer-cell">
            <el-radio-group v-model="form.tax_mode" size="small">
              <el-radio :value="1">含稅</el-radio>
              <el-radio :value="2">應稅</el-radio>
            </el-radio-group>
          </div>
          <div class="footer-cell"></div>
          <div class="footer-cell"></div>
          <!-- Row 3: 折扣%數 | 稅金%數 | 合計金額 | 空 -->
          <div class="footer-cell">
            折扣%數: <el-input-number v-model="form.discount_percent" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
          </div>
          <div class="footer-cell">
            稅金%數: <el-input-number v-model="form.tax_rate" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
          </div>
          <div class="footer-cell">
            合計金額: <b>{{ totalWithTax }}</b>
          </div>
          <div class="footer-cell"></div>
          <!-- Row 4: 折扣金額 | 稅金金額 | 發票金額 | 空 -->
          <div class="footer-cell">折扣金額: <el-input-number v-model="form.discount_amount" :min="0" size="small" style="width: 100px" /></div>
          <div class="footer-cell">稅金金額: <el-input-number v-model="form.tax_amount" :min="0" size="small" style="width: 100px" /></div>
          <div class="footer-cell">發票金額: <el-input-number v-model="form.invoice_amount" :min="0" size="small" style="width: 100px" /></div>
          <div class="footer-cell"></div>
          <!-- Row 5: 空 | 發票日期 | 發票號碼 | 沖銷金額 -->
          <div class="footer-cell"></div>
          <div class="footer-cell">發票日期: <el-input v-model="form.invoice_date" placeholder="YYYYMMDD" style="width: 120px" size="small" /></div>
          <div class="footer-cell">發票號碼: <el-input v-model="form.invoice_no" style="width: 120px" size="small" /></div>
          <div class="footer-cell">
            沖銷金額: <b>{{ totalWithTax }}</b>
          </div>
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

    <!-- 條碼匯入出貨 — 已抽到獨立元件 BarcodeShipmentDialog.vue -->
    <BarcodeShipmentDialog
      v-model:show="showBarcodeDialog"
      :customers="customers"
      :branch-customers="branchCustomers"
      :admins="admins"
      :auth-user-id="authStore.user?.id"
      :load-options="loadOptions"
    />
  </div>
</template>

<style scoped>
.shipment-footer {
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
/* .bc-price-input / .bc-price-paren 已隨 BarcodeShipmentDialog 抽出,改在元件內 scoped */
</style>

<style>
/* 出貨單 dialog (鍵盤輸入) 需要更大寬度;.barcode-dialog 規則已搬到 BarcodeShipmentDialog.vue */
.shipment-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
}

/* 移除 dialog body 的 padding-top，避免 sticky 表頭上方有間隙 */
.shipment-dialog.el-dialog.crud-dialog .el-dialog__body {
  padding-top: 0;
}
</style>
