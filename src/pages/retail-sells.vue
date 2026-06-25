<script setup>
import { getRetailSells, getRetailSell, createRetailSell, updateRetailSell, deleteRetailSell } from '@/api/retailSell'
import { searchProducts } from '@/api/purchase'
import { getMembers } from '@/api/member'
import { today } from '@/utils/date'
import { useDebouncedFn } from '@/utils/debounce'
import { createRaceGuard } from '@/utils/raceGuard'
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
const filterDateFrom = ref('')
const filterDateTo = ref(today())
const qtyMap = ref({})

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)
const admins = computed(() => optionsStore.admins)
const branchCustomers = computed(() => customers.value.filter((c) => c.branch_code))

// 分店下拉:code 前綴優先
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchCustomers)

// 預設篩選客戶 code=01
const filterCustomerId = ref(null)

async function loadOptions() {
  await optionsStore.load()
  // 預設選取 code=01 的客戶
  if (filterCustomerId.value === null) {
    const c01 = customers.value.find((c) => c.code === '01')
    if (c01) filterCustomerId.value = c01.id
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
    if (filterDateFrom.value) params.date_from = filterDateFrom.value
    if (filterDateTo.value) params.date_to = filterDateTo.value
    const res = await getRetailSells(params)
    const data = res.Data || {}
    items.value = data.items || []
    qtyMap.value = data.qty_map || {}
    total.value = res.Total || 0
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入銷售單失敗')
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

useDialogBodyLock(showDialog)

const { hasPrev, hasNext, goPrev, goNext } = useRowNavigator({
  items,
  editingId,
  openEdit: (row) => openEdit(row),
})

// 編輯模式下「儲存後不關閉」勾選狀態,預設打勾
const keepOpenAfterSave = ref(true)

const sellModeOptions = [
  { value: 1, label: '銷貨' },
  { value: 2, label: '退貨' },
  { value: 7, label: '贈品' },
]

const emptyForm = () => ({
  sell_date: today(),
  customer_id: null,
  sell_store: '',
  sell_person_id: authStore.user?.id || null,
  tax_rate: 5,
  tax_id: '',
  invoice_amount: 0,
  card_type: '',
  gift_type: '',
  credit_card_no: '',
  is_abnormal: false,
  items: [],
})

const form = ref(emptyForm())

const rules = {
  sell_date: [{ required: true, message: '請輸入銷售日期', trigger: 'blur' }],
  customer_id: [{ required: true, message: '請選擇分店', trigger: 'change' }],
}

// === 商品快速輸入 ===
const defaultInputRow = () => ({
  product_id: null,
  size_group_id: null,
  member_id: null,
  sell_price: 0,
  qty: 1,
  discount: 0,
  sell_mode: 1,
  size_option_id: null,
  cash_amount: 0,
  card_amount: 0,
  gift_amount: 0,
  _product: null,
  _sizeOptions: [],
  _member: null,
})
const inputRow = ref(defaultInputRow())

const productSuggestions = ref([])
const memberSuggestions = ref([])
const productLoading = ref(false)

const _productGuard = createRaceGuard()
const searchProduct = useDebouncedFn(async (query) => {
  if (!query || query.length < 1) {
    productSuggestions.value = []
    return
  }
  const token = _productGuard.next()
  productLoading.value = true
  try {
    const params = { search: query, page_size: 20 }
    if (form.value.sell_store) params.store_code = form.value.sell_store
    const res = await searchProducts(params)
    if (!_productGuard.isLatest(token)) return
    productSuggestions.value = res.Data || []
  } catch {
    if (_productGuard.isLatest(token)) productSuggestions.value = []
  } finally {
    if (_productGuard.isLatest(token)) productLoading.value = false
  }
}, 300)

function onProductChange(val) {
  if (val === null || val === undefined) {
    clearProductFields()
    return
  }
  const product = productSuggestions.value.find((p) => p.id === val)
  if (product) selectProduct(product)
}

function clearProductFields() {
  inputRow.value.product_id = null
  inputRow.value._product = null
  inputRow.value.size_group_id = null
  inputRow.value._sizeOptions = []
  inputRow.value.size_option_id = null
  inputRow.value.sell_price = 0
}

function selectProduct(product) {
  inputRow.value.product_id = product.id
  inputRow.value._product = product
  inputRow.value.sell_price = product.msrp || 0

  const groups = []
  if (product.size1_group) groups.push(product.size1_group)
  if (groups.length > 0) {
    inputRow.value.size_group_id = groups[0].id
  } else {
    inputRow.value.size_group_id = null
  }
  inputRow.value._sizeOptions = buildSizeOptions(product)
  inputRow.value.size_option_id = null
}

const _memberGuard = createRaceGuard()
async function searchMember(query) {
  if (!query || query.length < 1) {
    memberSuggestions.value = []
    return
  }
  const token = _memberGuard.next()
  try {
    const res = await getMembers({ search: query, page_size: 20 })
    if (!_memberGuard.isLatest(token)) return
    memberSuggestions.value = res.Data || []
  } catch {
    if (_memberGuard.isLatest(token)) memberSuggestions.value = []
  }
}

watch(
  () => inputRow.value.member_id,
  (val) => {
    if (val) {
      const m = memberSuggestions.value.find((x) => x.id === val)
      if (m) inputRow.value._member = m
    } else {
      inputRow.value._member = null
    }
  },
)

// === 明細編輯狀態 ===
const editingItemIndex = ref(null) // 正在編輯的明細行 index

function onRowClick(row, column, event) {
  const index = form.value.items.indexOf(row)
  if (index === -1) return
  editingItemIndex.value = index

  // 帶入商品輸入區
  // 先填入商品/會員選項讓 el-select 能顯示 label
  if (row._product) {
    productSuggestions.value = [row._product]
  } else {
    productSuggestions.value = []
  }
  if (row._member) {
    memberSuggestions.value = [row._member]
  } else {
    memberSuggestions.value = []
  }
  inputRow.value = {
    product_id: row.product_id,
    size_group_id: row.size_group_id,
    member_id: row.member_id,
    sell_price: row.sell_price,
    qty: row.total_qty,
    discount: row.discount,
    sell_mode: row.sell_mode || 1,
    size_option_id: row.sizes?.[0]?.size_option_id || null,
    cash_amount: row.cash_amount || 0,
    card_amount: row.card_amount || 0,
    gift_amount: row.gift_amount || 0,
    _product: row._product,
    _sizeOptions: buildSizeOptions(
      row._product,
      row.sizes?.[0]?.size_option_id,
      Object.fromEntries((row.sizes || []).map((s) => [s.size_option_id, s.qty])),
    ),
    _member: row._member,
  }
}

// 從商品取得尺碼選項(全部顯示,庫存只當參考數字,允許負庫存)
// currentSizeOptionId / addBackQty: 保留參數以維持呼叫端相容性,目前只用於計算 _stock 顯示
function buildSizeOptions(product, currentSizeOptionId = null, addBackQty = {}) {
  if (!product) return []
  const stockMap = {}
  for (const ss of product.size_stocks || []) {
    stockMap[ss.size_option_id] = (stockMap[ss.size_option_id] || 0) + ss.qty
  }
  for (const [soid, qty] of Object.entries(addBackQty)) {
    stockMap[Number(soid)] = (stockMap[Number(soid)] || 0) + qty
  }
  const groups = []
  if (product.size1_group) groups.push(product.size1_group)
  if (product.size2_group) groups.push(product.size2_group)
  if (product.size3_group) groups.push(product.size3_group)
  if (groups.length === 0) return []
  const allOptions = groups[0].options || []
  return allOptions.map((o) => ({ ...o, _stock: stockMap[o.id] || 0 }))
}

function tableRowClassName({ row }) {
  const index = form.value.items.indexOf(row)
  return index === editingItemIndex.value ? 'active-row' : ''
}

function addItem() {
  if (!inputRow.value.product_id) {
    ElMessage.warning('請先選擇商品')
    return
  }
  if (!inputRow.value.size_option_id) {
    ElMessage.warning('請選擇尺碼')
    return
  }
  if (inputRow.value.qty <= 0) {
    ElMessage.warning('數量需大於 0')
    return
  }

  const sellMode = inputRow.value.sell_mode || 1
  const sellPrice = inputRow.value.sell_price
  const discount = inputRow.value.discount

  // 非贈品不可輸入 0
  if (sellMode !== 7 && sellPrice <= 0) {
    ElMessage.warning('非贈品單價不可為 0')
    return
  }

  const totalAmount = computeItemAmount({
    sell_mode: sellMode,
    sell_price: sellPrice,
    total_qty: inputRow.value.qty,
    discount: discount,
  })

  const sizeOption = inputRow.value._sizeOptions.find((o) => o.id === inputRow.value.size_option_id)

  const itemData = {
    product_id: inputRow.value.product_id,
    size_group_id: inputRow.value.size_group_id,
    member_id: inputRow.value.member_id,
    sell_price: sellPrice,
    discount: discount,
    total_qty: inputRow.value.qty,
    total_amount: totalAmount,
    sell_mode: sellMode,
    cash_amount: inputRow.value.cash_amount,
    card_amount: inputRow.value.card_amount,
    gift_amount: inputRow.value.gift_amount,
    sizes: [{ size_option_id: inputRow.value.size_option_id, qty: inputRow.value.qty }],
    _product: inputRow.value._product,
    _sizeGroupCode: inputRow.value._sizeOptions.length > 0 ? inputRow.value._product?.size1_group?.code || '' : '',
    _sizeLabel: sizeOption?.label || '',
    _member: inputRow.value._member,
    _memberCode: inputRow.value._member?.code || '',
    _memberName: inputRow.value._member?.name || '',
  }

  if (editingItemIndex.value !== null) {
    // 更新既有明細
    itemData.item_order = form.value.items[editingItemIndex.value].item_order
    form.value.items.splice(editingItemIndex.value, 1, itemData)
    editingItemIndex.value = null
  } else {
    // 新增明細
    itemData.item_order = form.value.items.length
    form.value.items.push(itemData)
  }

  resetInputRow()
}

function resetInputRow() {
  editingItemIndex.value = null
  inputRow.value = defaultInputRow()
  productSuggestions.value = []
  memberSuggestions.value = []
}

function removeItem(index) {
  form.value.items.splice(index, 1)
}

// === 摘要 ===
// 明細金額一律以正數儲存；退貨(sell_mode=2)在合計時 *-1
const signOf = (mode) => (mode === 2 ? -1 : 1)
// 即時用 sell_price/qty/discount/sell_mode 算金額,不信賴 item.total_amount
// (舊資料的 total_amount 可能是舊公式存的,會跟現在公式對不齊)
function computeItemAmount(item) {
  const sellMode = item.sell_mode || 1
  if (sellMode === 7) return 0
  const sellPrice = item.sell_price || 0
  const qty = item.total_qty || 0
  const discount = item.discount || 0
  const unitPrice = discount > 0 && discount < 100 ? (sellPrice * discount) / 100 : sellPrice
  return Math.round(qty * unitPrice)
}
const summaryTotalQty = computed(() => form.value.items.reduce((s, i) => s + signOf(i.sell_mode || 1) * (i.total_qty || 0), 0))
const summaryTotalAmount = computed(() => form.value.items.reduce((s, i) => s + signOf(i.sell_mode || 1) * computeItemAmount(i), 0))
const summaryCash = computed(() => form.value.items.reduce((s, i) => s + signOf(i.sell_mode || 1) * (i.cash_amount || 0), 0))
const summaryCard = computed(() => form.value.items.reduce((s, i) => s + signOf(i.sell_mode || 1) * (i.card_amount || 0), 0))
const summaryGift = computed(() => form.value.items.reduce((s, i) => s + signOf(i.sell_mode || 1) * (i.gift_amount || 0), 0))
const paymentTotal = computed(() => summaryCash.value + summaryCard.value + summaryGift.value)

// === Dialog 開啟 ===
async function openCreate() {
  if (dialogLoading.value) return
  dialogTitle.value = '新增銷售單'
  editingId.value = null
  form.value = emptyForm()
  // 預設分店=列表篩選的客戶
  if (filterCustomerId.value) {
    form.value.customer_id = filterCustomerId.value
    const c = customers.value.find((x) => x.id === filterCustomerId.value)
    if (c) form.value.sell_store = c.branch_code || ''
  }
  showDialog.value = true
  dialogLoading.value = true
  try {
    await loadOptions()
  } finally {
    dialogLoading.value = false
  }
}

async function openEdit(row) {
  if (dialogLoading.value) return
  dialogTitle.value = '修改銷售單'
  editingId.value = row.id
  form.value = emptyForm()
  showDialog.value = true
  dialogLoading.value = true
  try {
    const [, res] = await Promise.all([loadOptions(), getRetailSell(row.id)])
    const data = res.Data || {}
    // 後端統一將銷貨單 detail 包成 { retail_sell, can_change_customer }；舊版直接回 RetailSell，做向下相容
    const d = data.retail_sell || data
    form.value = {
      sell_date: d.sell_date,
      customer_id: d.customer_id,
      sell_store: d.sell_store || '',
      sell_person_id: d.sell_person_id,
      tax_rate: d.tax_rate || 5,
      tax_id: d.tax_id || '',
      invoice_amount: d.invoice_amount || 0,
      card_type: d.card_type || '',
      gift_type: d.gift_type || '',
      credit_card_no: d.credit_card_no || '',
      is_abnormal: d.is_abnormal || false,
      items: (d.items || []).map((item) => {
        const sizeOption = item.sizes?.[0]?.size_option || null
        return {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          member_id: item.member_id,
          item_order: item.item_order,
          sell_price: item.sell_price,
          discount: item.discount,
          total_qty: item.total_qty,
          total_amount: item.total_amount,
          sell_mode: item.sell_mode || 1,
          cash_amount: item.cash_amount || 0,
          card_amount: item.card_amount || 0,
          gift_amount: item.gift_amount || 0,
          sizes: (item.sizes || []).map((s) => ({ size_option_id: s.size_option_id, qty: s.qty })),
          _product: item.product,
          _sizeGroupCode: item.size_group?.code || item.product?.size1_group?.code || '',
          _sizeLabel: sizeOption?.label || '',
          _member: item.member,
          _memberCode: item.member?.code || '',
          _memberName: item.member?.name || '',
        }
      }),
    }
  } catch (err) {
    ElMessage.error('載入銷售單失敗')
    showDialog.value = false
  } finally {
    dialogLoading.value = false
  }
}

function onDialogOpen() {
  resetInputRow()
  nextTick(() => formRef.value?.clearValidate())
}

// === 分店選擇時同步 sell_store ===
function onCustomerChange(val) {
  const c = customers.value.find((x) => x.id === val)
  if (c) form.value.sell_store = c.branch_code || ''
}

// === 提交 ===
const submitting = ref(false)

async function submitForm() {
  if (submitting.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }

  if (!form.value.items.length) {
    ElMessage.warning('請至少新增一筆商品明細')
    return
  }

  const payload = {
    sell_date: form.value.sell_date,
    customer_id: form.value.customer_id,
    sell_store: form.value.sell_store,
    sell_person_id: form.value.sell_person_id,
    tax_rate: form.value.tax_rate,
    tax_id: form.value.tax_id,
    invoice_amount: form.value.invoice_amount,
    card_type: form.value.card_type,
    gift_type: form.value.gift_type,
    credit_card_no: form.value.credit_card_no,
    is_abnormal: form.value.is_abnormal,
    items: form.value.items.map((item, idx) => ({
      product_id: item.product_id,
      size_group_id: item.size_group_id,
      member_id: item.member_id,
      item_order: idx,
      sell_price: item.sell_price,
      discount: item.discount,
      sell_mode: item.sell_mode || 1,
      cash_amount: item.cash_amount || 0,
      card_amount: item.card_amount || 0,
      gift_amount: item.gift_amount || 0,
      sizes: (item.sizes || []).filter((s) => s.qty > 0),
    })),
  }

  submitting.value = true
  try {
    const wasEditing = !!editingId.value
    if (editingId.value) {
      await updateRetailSell(editingId.value, payload)
      ElMessage.success('更新成功')
    } else {
      await createRetailSell(payload)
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
  await ElMessageBox.confirm(`確定要刪除銷售單「${row.sell_no}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteRetailSell(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '刪除失敗')
  }
}

function sellModeLabel(mode) {
  return sellModeOptions.find((o) => o.value === mode)?.label || '銷貨'
}

function sellModeTagType(mode) {
  if (mode === 2) return 'danger'
  if (mode === 7) return 'warning'
  return ''
}
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">店櫃銷售作業</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增銷售單
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap gap-3">
        <el-input v-model="search" placeholder="搜尋銷售單號..." clearable :disabled="loading" style="width: 240px" @keydown.enter.prevent="doSearch">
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
          placeholder="分店"
          clearable
          filterable
          :filter-method="branchFilterMethod"
          @visible-change="onBranchVisibleChange"
          :disabled="loading"
          style="width: 200px"
          v-bind="customersBind"
        >
          <el-option v-for="c in displayedBranchCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>

      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column label="銷售日期" width="120" sortable prop="sell_date" />
        <el-table-column prop="sell_no" label="銷售單號" width="200" sortable />
        <el-table-column label="分店" width="160">
          <template #default="{ row }">{{ row.customer?.short_name || row.customer?.name || '' }}</template>
        </el-table-column>
        <el-table-column label="銷售員" width="120">
          <template #default="{ row }">{{ row.sell_person?.name || '' }}</template>
        </el-table-column>
        <el-table-column label="數量" width="80" align="right">
          <template #default="{ row }">{{ qtyMap[row.id] || 0 }}</template>
        </el-table-column>
        <el-table-column label="收現" width="100" align="right">
          <template #default="{ row }">{{ row.cash_amount || 0 }}</template>
        </el-table-column>
        <el-table-column label="刷卡" width="100" align="right">
          <template #default="{ row }">{{ row.card_amount || 0 }}</template>
        </el-table-column>
        <el-table-column label="禮券" width="100" align="right">
          <template #default="{ row }">{{ row.gift_amount || 0 }}</template>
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
      :title="editingId ? `${dialogTitle} - ${items.find((i) => i.id === editingId)?.sell_no || ''}` : dialogTitle"
      top="1vh"
      :close-on-click-modal="false"
      class="crud-dialog retail-sell-dialog"
      :destroy-on-close="true"
      @open="onDialogOpen"
    >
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
        class="sell-form"
      >
        <div class="form-grid-4">
          <el-form-item label="分店" prop="customer_id" class="col-grow">
            <el-select
              v-model="form.customer_id"
              placeholder="請選擇"
              clearable
              filterable
              :filter-method="branchFilterMethod"
              @visible-change="onBranchVisibleChange"
              v-bind="customersBind"
              @change="onCustomerChange"
            >
              <el-option v-for="c in displayedBranchCustomers" :key="c.id" :label="`${c.code} ${c.short_name || c.name}`" :value="c.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="銷售日期" prop="sell_date" class="col-date">
            <el-input v-model="form.sell_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="銷售人員" class="col-grow">
            <el-select v-model="form.sell_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item v-if="editingId" class="col-flag" label-width="0">
            <el-checkbox v-model="form.is_abnormal">異常銷售</el-checkbox>
          </el-form-item>
        </div>

        <!-- 商品快速輸入 -->
        <div class="section-title">商品輸入</div>
        <div class="input-row">
          <div class="input-cell" style="flex: 0 0 160px">
            <label>商品型號</label>
            <el-select
              v-model="inputRow.product_id"
              filterable
              remote
              clearable
              :remote-method="searchProduct"
              :loading="productLoading"
              placeholder="輸入型號搜尋..."
              size="default"
              style="width: 100%"
              @change="onProductChange"
            >
              <el-option v-for="p in productSuggestions" :key="p.id" :label="p.model_code" :value="p.id">
                <span>{{ p.model_code }}</span>
                <span style="color: #999; margin-left: 8px">{{ p.name_spec }}</span>
              </el-option>
            </el-select>
          </div>
          <div class="input-cell" style="flex: 0 0 50px">
            <label>段碼</label>
            <span class="input-cell-text">{{ inputRow._product?.size1_group?.code || '-' }}</span>
          </div>
          <div class="input-cell" style="flex: 0 0 100px">
            <label>尺碼</label>
            <el-select v-model="inputRow.size_option_id" placeholder="選擇" clearable filterable size="default" style="width: 100%">
              <el-option v-for="o in inputRow._sizeOptions" :key="o.id" :label="`${o.label} (${o._stock})`" :value="o.id" />
            </el-select>
          </div>
          <div class="input-cell" style="flex: 0 0 160px">
            <label>會員</label>
            <el-select
              v-model="inputRow.member_id"
              placeholder="會員編號..."
              filterable
              remote
              clearable
              :remote-method="searchMember"
              size="default"
              style="width: 100%"
              @clear="inputRow._member = null"
            >
              <el-option v-for="m in memberSuggestions" :key="m.id" :label="`${m.code} ${m.name}`" :value="m.id" />
            </el-select>
          </div>
          <div class="input-cell">
            <label>單價</label>
            <el-input-number v-model="inputRow.sell_price" :min="0" :precision="0" size="default" style="width: 100px" controls-position="right" />
          </div>
          <div class="input-cell">
            <label>數量</label>
            <el-input-number v-model="inputRow.qty" :min="1" size="default" style="width: 80px" controls-position="right" />
          </div>
          <div class="input-cell">
            <label>收現金額</label>
            <el-input-number v-model="inputRow.cash_amount" :min="0" :precision="0" size="default" style="width: 100px" controls-position="right" />
          </div>
          <div class="input-cell">
            <label>刷卡金額</label>
            <el-input-number v-model="inputRow.card_amount" :min="0" :precision="0" size="default" style="width: 100px" controls-position="right" />
          </div>
          <div class="input-cell">
            <label>禮券金額</label>
            <el-input-number v-model="inputRow.gift_amount" :min="0" :precision="0" size="default" style="width: 100px" controls-position="right" />
          </div>
          <div class="input-cell" style="flex: 0 0 110px">
            <label>異動</label>
            <el-select v-model="inputRow.sell_mode" size="default" style="width: 100%">
              <el-option v-for="o in sellModeOptions" :key="o.value" :label="o.label" :value="o.value" />
            </el-select>
          </div>
          <div class="input-cell input-buttons">
            <el-button @click="resetInputRow" size="default">重新輸入</el-button>
            <el-button type="primary" size="default" @click="addItem">輸入確定</el-button>
          </div>
        </div>

        <!-- 明細表格 -->
        <div class="section-title">銷售明細</div>
        <el-table
          :data="form.items"
          stripe
          size="small"
          class="sell-detail-table"
          :row-class-name="tableRowClassName"
          @row-click="onRowClick"
          style="cursor: pointer; width: 100%"
        >
          <el-table-column label="#" width="50" type="index" />
          <el-table-column label="商品型號" width="140">
            <template #default="{ row }">{{ row._product?.model_code || '' }}</template>
          </el-table-column>
          <el-table-column label="段碼" width="60">
            <template #default="{ row }">{{ row._sizeGroupCode || '' }}</template>
          </el-table-column>
          <el-table-column label="尺碼" width="60">
            <template #default="{ row }">{{ row._sizeLabel || '' }}</template>
          </el-table-column>
          <el-table-column label="會員編號" min-width="100">
            <template #default="{ row }">{{ row._memberCode || '' }}</template>
          </el-table-column>
          <el-table-column label="會員姓名" min-width="100">
            <template #default="{ row }">{{ row._memberName || '' }}</template>
          </el-table-column>
          <el-table-column label="單價" width="80" align="right" prop="sell_price" />
          <el-table-column label="數量" width="55" align="right" prop="total_qty" />
          <el-table-column label="收現金額" width="90" align="right">
            <template #default="{ row }">{{ row.cash_amount || 0 }}</template>
          </el-table-column>
          <el-table-column label="刷卡金額" width="90" align="right">
            <template #default="{ row }">{{ row.card_amount || 0 }}</template>
          </el-table-column>
          <el-table-column label="禮券金額" width="90" align="right">
            <template #default="{ row }">{{ row.gift_amount || 0 }}</template>
          </el-table-column>
          <el-table-column label="異動" width="70">
            <template #default="{ row }">
              <el-tag :type="sellModeTagType(row.sell_mode)" size="small">{{ sellModeLabel(row.sell_mode) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="70">
            <template #default="{ $index }">
              <el-button type="danger" link size="small" @click="removeItem($index)">刪除</el-button>
            </template>
          </el-table-column>
        </el-table>

        <!-- 匯總區(壓成 1 排) -->
        <div class="sell-footer">
          <div class="footer-cell">
            數量合計: <b>{{ summaryTotalQty }}</b>
          </div>
          <div class="footer-cell">
            金額合計: <b>{{ summaryTotalAmount }}</b>
          </div>
          <div class="footer-cell">
            收現合計: <b>{{ summaryCash }}</b>
          </div>
          <div class="footer-cell">
            刷卡合計: <b>{{ summaryCard }}</b>
          </div>
          <div class="footer-cell">
            禮券合計: <b>{{ summaryGift }}</b>
          </div>
          <div class="footer-cell">
            付款合計: <b :style="{ color: paymentTotal !== summaryTotalAmount ? 'red' : '' }">{{ paymentTotal }}</b>
          </div>
        </div>

        <!-- 發票區 -->
        <div class="section-title">發票資訊</div>
        <div class="form-grid-5">
          <el-form-item label="統一編號">
            <el-input v-model="form.tax_id" />
          </el-form-item>
          <el-form-item label="發票金額">
            <el-input-number v-model="form.invoice_amount" :min="0" :precision="0" controls-position="right" style="width: 100%" />
          </el-form-item>
          <el-form-item label="信用卡別">
            <el-input v-model="form.card_type" />
          </el-form-item>
          <el-form-item label="禮券別">
            <el-input v-model="form.gift_type" />
          </el-form-item>
          <el-form-item label="信用卡號">
            <el-input v-model="form.credit_card_no" />
          </el-form-item>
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
            <el-button @click="showDialog = false">取消</el-button>
            <el-button type="primary" :loading="submitting" @click="submitForm">確認</el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.input-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  align-items: flex-end;
  padding: 4px 8px 6px;
  background: #f5f7fa;
  border-radius: 4px;
  margin-bottom: 4px;
  overflow: visible;
}
.input-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  position: relative;
  flex: 1;
  min-width: 80px;
  overflow: visible;
}
.input-cell label {
  font-size: 12px;
  color: #606266;
}
.input-cell-text {
  height: 32px;
  line-height: 32px;
}
.input-buttons {
  display: flex;
  flex-direction: column !important;
  gap: 4px !important;
  min-width: 90px;
}
.input-buttons .el-button {
  width: 100%;
  margin-left: 0 !important;
}
.sell-footer {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 0;
  border: 1px solid #dcdfe6;
  font-size: 17px;
  margin-top: 4px;
}
.footer-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid #ebeef5;
  white-space: nowrap;
  min-height: 28px;
}
.form-grid-4 {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}
.form-grid-4 > .el-form-item {
  min-width: 0;
}
.form-grid-4 > .col-grow {
  flex: 1 1 280px;
}
.form-grid-4 > .col-date {
  flex: 0 0 280px;
}
.form-grid-4 > .col-flag {
  flex: 0 0 160px;
}
.form-grid-5 {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 0 16px;
}
.sell-form .el-form-item {
  margin-bottom: 4px;
}
.sell-form .section-title {
  margin: 2px 0 2px;
  padding-bottom: 2px;
  border-bottom: none;
}
</style>

<style>
.retail-sell-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
  height: 98vh;
  margin-top: 0.5vh !important;
  display: flex;
  flex-direction: column;
}
.retail-sell-dialog .el-dialog__header {
  padding: 4px 20px 2px !important;
}
.retail-sell-dialog .el-dialog__body {
  flex: 1;
  overflow: hidden;
  padding: 4px 20px !important;
}
.retail-sell-dialog .el-dialog__footer {
  padding: 2px 20px !important;
}
.sell-form {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.sell-form .section-title {
  flex-shrink: 0;
}
.sell-form .form-grid-3,
.sell-form .form-grid-5,
.sell-form .input-row,
.sell-form .sell-footer {
  flex-shrink: 0;
}
.sell-detail-table {
  flex: 1;
  min-height: 0;
}
.el-table .active-row td.el-table__cell {
  background-color: #ecf5ff !important;
}
</style>
