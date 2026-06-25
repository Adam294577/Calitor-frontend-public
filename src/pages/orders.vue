<script setup>
import { getOrders, getOrder, createOrder, updateOrder, deleteOrder, stopOrder, getCustomerOrderOutstandingMap } from '@/api/order'
import { getBrands } from '@/api/masterData'
import { today } from '@/utils/date'
import { sortItemsByModelCode } from '@/utils/modelCodeSort'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useRowNavigator } from '@/hooks/useRowNavigator'
import { useAuthStore } from '@/stores/useAuthStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import SizeQtyTable from '@/components/SizeQtyTable.vue'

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
const filterDeliveryStatus = ref(null)

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)
const admins = computed(() => optionsStore.admins)
const brands = ref([])

// 庫點：只顯示有 branch_code 的客戶（供「訂貨庫點」用）
const branchCustomers = computed(() => customers.value.filter((c) => c.branch_code))

// 客戶下拉:code 前綴優先,輸入 90 時 9005/9021 排在 1906/1907 前
const { displayed: displayedCustomers, filterMethod: customerFilterMethod, onVisibleChange: onCustomerVisibleChange } = useCodeQueryFilter(customers)
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchCustomers)

async function loadOptions() {
  // 個別容錯:任一 endpoint 沒權限不應拖垮其他
  const [, brandRes] = await Promise.allSettled([optionsStore.load(), getBrands({ page_size: 9999 })])
  if (brandRes.status === 'fulfilled') brands.value = brandRes.value.Data || []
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
    if (filterDeliveryStatus.value !== null && filterDeliveryStatus.value !== '') params.delivery_status = filterDeliveryStatus.value
    const res = await getOrders(params)
    items.value = res.Data || []
    total.value = res.Total || 0
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入訂貨單失敗')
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
  filterDeliveryStatus.value = null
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
const orderShippedMap = ref({})
const orderShipmentNos = ref({})
// 此客戶跨單對所有型號的「總未交量」(productID-sizeOptionID -> qty)
const customerOutstandingMap = ref({})
// 編輯模式下，是否允許切換客戶／訂貨庫點（後端依本單是否已被出貨判斷）
const canChangeCustomer = ref(true)

useDialogBodyLock(showDialog)

const { hasPrev, hasNext, goPrev, goNext } = useRowNavigator({
  items,
  editingId,
  openEdit: (row) => openEdit(row),
})

// 編輯模式下「儲存後不關閉」勾選狀態,預設打勾
const keepOpenAfterSave = ref(true)

const emptyForm = () => ({
  order_date: today(),
  customer_id: null,
  fill_person_id: authStore.user?.id || null,
  salesman_id: null,
  deal_mode: 1,
  client_order_id: '',
  brand_id: null,
  order_store: '',
  remark: '',
  tax_mode: 2,
  tax_rate: 5,
  items: [],
})

const form = ref(emptyForm())

// 抽成函式，新增／編輯模式切換客戶時統一呼叫
// 編輯模式排除自身（editingId）—— 顯示用的數量會由 SizeQtyTable 從 form 內疊加，避免雙重計算
async function fetchCustomerOutstandingMap(cid) {
  if (!cid) {
    customerOutstandingMap.value = {}
    return
  }
  try {
    const res = await getCustomerOrderOutstandingMap(cid, editingId.value || undefined)
    customerOutstandingMap.value = res.Data?.customer_outstanding || {}
  } catch {
    customerOutstandingMap.value = {}
  }
}

// 切換客戶時更新 salesman / 含稅模式 / 未交量 map（明細沿用，由使用者自行確認是否需要調整）
function onCustomerChange(val) {
  form.value.customer_id = val
  if (!val) {
    form.value.salesman_id = null
    customerOutstandingMap.value = {}
    return
  }
  const c = customers.value.find((x) => x.id === val)
  form.value.salesman_id = c?.salesman_id ?? null
  form.value.tax_mode = c?.tax_mode ?? 2
  form.value.tax_rate = c?.tax_rate ?? 5
  fetchCustomerOutstandingMap(val)
}

const rules = {
  order_date: [{ required: true, message: '請選擇日期', trigger: 'blur' }],
  customer_id: [{ required: true, message: '請選擇客戶', trigger: 'change' }],
  order_store: [{ required: true, message: '請選擇訂貨庫點', trigger: 'change' }],
}

// 對帳品牌變更時清空商品
async function onBrandChange(val) {
  const hasProducts = form.value.items.some((i) => i.product_id)
  if (hasProducts) {
    try {
      await ElMessageBox.confirm('已選擇的商品將會清除，確定要更換對帳品牌嗎？', '提示', { type: 'warning' })
      form.value.items = []
      form.value.brand_id = val
    } catch {
      // 取消
    }
  } else {
    form.value.brand_id = val
  }
}

const editingCustomerLabel = ref('')

async function openCreate({ keepDialogOpen = false } = {}) {
  if (dialogLoading.value) return
  dialogTitle.value = '新增訂貨單'
  editingId.value = null
  form.value = emptyForm()
  editingCustomerLabel.value = ''
  canChangeCustomer.value = true
  orderShippedMap.value = {}
  orderShipmentNos.value = {}
  customerOutstandingMap.value = {}
  activeItemIndex.value = null
  if (!keepDialogOpen) showDialog.value = true
  dialogLoading.value = true
  try {
    // 連續新增時 dialog 不關,options 已載過,不重抓 (廠商/品牌/類別等)
    if (!keepDialogOpen) await loadOptions()
    const branch01 = branchCustomers.value.find((c) => c.code === '01')
    if (branch01) form.value.order_store = branch01.branch_code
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
  dialogTitle.value = '修改訂貨單'
  editingId.value = row.id
  form.value = emptyForm()
  activeItemIndex.value = null // 上/下筆切換時也要清,避免父層持有上一筆的選中索引
  showDialog.value = true
  dialogLoading.value = true
  try {
    const [, res] = await Promise.all([loadOptions(), getOrder(row.id)])
    const data = res.Data
    const d = data.order
    const cust = d.customer || row.customer
    editingCustomerLabel.value = cust ? `${cust.code} ${cust.name}` : `客戶 #${d.customer_id}`
    canChangeCustomer.value = data.can_change_customer !== false
    const shipped = data.shipped || {}
    orderShippedMap.value = shipped
    orderShipmentNos.value = data.shipment_nos || {}
    customerOutstandingMap.value = data.customer_outstanding || {}
    form.value = {
      order_date: d.order_date,
      customer_id: d.customer_id,
      fill_person_id: d.fill_person_id,
      salesman_id: d.salesman_id,
      deal_mode: d.deal_mode,
      client_order_id: d.client_order_id || '',
      brand_id: d.brand_id,
      order_store: d.order_store || '',
      remark: d.remark || '',
      tax_mode: d.tax_mode,
      tax_rate: d.tax_rate,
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

        // 庫存
        const stockMap = {}
        let stockTotal = 0
        for (const ss of item.product?.size_stocks || []) {
          stockMap[ss.size_option_id] = (stockMap[ss.size_option_id] || 0) + ss.qty
          stockTotal += ss.qty
        }

        return {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          item_order: item.item_order,
          advice_price: item.advice_price,
          discount: item.discount,
          order_price: item.order_price,
          non_tax_price: item.non_tax_price,
          supplement: item.supplement || 0,
          expected_date: item.expected_date || '',
          client_good_id: item.client_good_id || '',
          cancel_flag: item.cancel_flag >= 2 ? 2 : 1,
          sizes: options.map((o) => ({ size_option_id: o.id, qty: sizeQty[o.id] || 0 })),
          _sizeOptions: options,
          _sizeGroups: groups,
          _product: item.product,
          _sizeQty: sizeQty,
          _orderItemId: item.id,
          _stockMap: stockMap,
          _stockTotal: stockTotal,
          _isStopped: item.cancel_flag >= 2,
        }
      }),
    }
    // 舊資料的 item_order 可能不是自然序,開啟視窗時也排一次,
    // 讓畫面立刻顯示與報表/列印一致的順序。
    form.value.items = sortItemsByModelCode(form.value.items)
  } catch (err) {
    ElMessage.error('載入訂貨單失敗')
    showDialog.value = false
  } finally {
    dialogLoading.value = false
  }
}

function onDialogOpen() {
  nextTick(() => formRef.value?.clearValidate())
}

const submitting = ref(false)

async function submitForm({ continueMode = false } = {}) {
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
        item_order: idx,
        advice_price: item.advice_price,
        discount: item.discount,
        order_price: item.order_price,
        non_tax_price: item.non_tax_price,
        supplement: item.supplement,
        expected_date: item.expected_date,
        client_good_id: item.client_good_id || '',
        cancel_flag: item.cancel_flag || 1,
        sizes: (item.sizes || []).filter((s) => s.qty > 0),
      })),
  }

  submitting.value = true
  try {
    if (editingId.value) {
      await updateOrder(editingId.value, payload)
      ElMessage.success('更新成功')
    } else {
      await createOrder(payload)
      ElMessage.success('新增成功')
    }
    if (continueMode && !editingId.value) {
      await fetchData()
      await openCreate({ keepDialogOpen: true })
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

async function handleDelete(row) {
  await ElMessageBox.confirm(`確定要刪除訂貨單「${row.order_no}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteOrder(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '刪除失敗')
  }
}

async function handleStop(row) {
  await ElMessageBox.confirm(`確定要停貨「${row.order_no}」嗎？停貨後所有明細將無法修改，出貨也不再顯示此訂單的明細。`, '確認停貨', {
    type: 'warning',
  })
  try {
    await stopOrder(row.id)
    ElMessage.success('停貨成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '停貨失敗')
  }
}

// === 交貨狀態 ===
const deliveryStatusMap = {
  0: { label: '未交', type: 'info' },
  1: { label: '部分交貨', type: 'warning' },
  2: { label: '已交齊', type: 'success' },
}

// === 摘要計算 ===
const activeItemIndex = ref(null)

const summaryNameSpec = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  if (!item?._product) return '-'
  return item._product.name_spec || item._product.model_code
})

const summaryClientGoodID = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  return item?.client_good_id || '-'
})

// 出貨單號：依 active 列顯示（可能有多筆）
const summaryShipmentNos = computed(() => {
  if (activeItemIndex.value === null) return ''
  const item = form.value.items[activeItemIndex.value]
  if (!item?._orderItemId) return ''
  const nos = orderShipmentNos.value[item._orderItemId] || []
  return nos.join(', ')
})

const summaryTotalQty = computed(() =>
  form.value.items.reduce((sum, item) => {
    const qty = item._sizeQty ? Object.values(item._sizeQty).reduce((s, q) => s + (q || 0), 0) : 0
    return sum + qty
  }, 0),
)

// 上方合計金額 = sum(qty * order_price)（單價即未稅）
const summaryTotalAmount = computed(() =>
  form.value.items.reduce((sum, item) => {
    const qty = item._sizeQty ? Object.values(item._sizeQty).reduce((s, q) => s + (q || 0), 0) : 0
    return sum + qty * (item.order_price || 0)
  }, 0),
)

// 稅金 = 未稅合計 * 稅率%
const taxAmount = computed(() => {
  if (form.value.tax_mode === 1) return 0
  return Math.round((summaryTotalAmount.value * (form.value.tax_rate || 0)) / 100)
})

// 下方合計金額 = 未稅 + 稅金
const totalWithTax = computed(() => summaryTotalAmount.value + taxAmount.value)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">客戶訂貨作業</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增訂貨單
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap gap-3">
        <el-input v-model="search" placeholder="搜尋訂貨單號..." clearable :disabled="loading" style="width: 240px" @keydown.enter.prevent="doSearch">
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
        <!-- 交貨狀態因舊資料遷移後顯示不準，暫時隱藏
        <el-select v-model="filterDeliveryStatus" placeholder="交貨狀態" clearable :disabled="loading" style="width: 140px">
          <el-option :value="0" label="未交" />
          <el-option :value="1" label="部分交貨" />
          <el-option :value="2" label="已交齊" />
        </el-select>
        -->

        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>

      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="order_no" label="訂貨單號" width="200" sortable />
        <el-table-column label="訂貨日期" width="120" sortable prop="order_date">
          <template #default="{ row }">{{ row.order_date }}</template>
        </el-table-column>
        <el-table-column label="客戶" width="160">
          <template #default="{ row }">{{ row.customer ? `${row.customer.code} ${row.customer.name}` : '' }}</template>
        </el-table-column>
        <el-table-column label="對帳品牌" width="100">
          <template #default="{ row }">{{ row.brand?.code || '' }}</template>
        </el-table-column>
        <el-table-column label="交易方式" width="80">
          <template #default="{ row }">{{ row.deal_mode === 1 ? '買斷' : '寄賣' }}</template>
        </el-table-column>
        <!-- 交貨狀態因舊資料遷移後顯示不準，暫時隱藏
        <el-table-column label="交貨狀態" width="110">
          <template #default="{ row }">
            <el-tag :type="deliveryStatusMap[row.delivery_status]?.type || 'info'" size="small">
              {{ deliveryStatusMap[row.delivery_status]?.label || '未知' }}
            </el-tag>
          </template>
        </el-table-column>
        -->
        <el-table-column label="操作" width="280">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-button type="warning" plain :disabled="row.delivery_status >= 2" @click="handleStop(row)">停貨</el-button>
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
      class="crud-dialog order-dialog"
      :destroy-on-close="true"
      @open="onDialogOpen"
    >
      <template #header>
        <div style="display: flex; align-items: center; gap: 16px">
          <span>{{ dialogTitle }}</span>
          <span v-if="editingId" class="font-600" style="color: var(--el-color-primary)">{{ items.find((i) => i.id === editingId)?.order_no }}</span>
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
          <el-form-item label="訂貨日期" prop="order_date">
            <el-input v-model="form.order_date" placeholder="YYYYMMDD" />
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
        <div class="form-grid-3">
          <el-form-item label="客戶" prop="customer_id">
            <el-tooltip v-if="editingId && !canChangeCustomer" content="本單已有出貨紀錄，無法更換客戶" placement="top">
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
          <el-form-item label="對帳品牌">
            <el-select :model-value="form.brand_id" filterable placeholder="選擇品牌" clearable @change="onBrandChange">
              <el-option v-for="b in brands" :key="b.id" :label="`${b.code}-${b.name}`" :value="b.id" />
            </el-select>
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="客戶單號">
            <el-input v-model="form.client_order_id" />
          </el-form-item>
          <el-form-item label="訂貨庫點" prop="order_store">
            <el-select
              v-model="form.order_store"
              placeholder="請選擇"
              clearable
              filterable
              :filter-method="branchFilterMethod"
              @visible-change="onBranchVisibleChange"
              :disabled="!!editingId"
              v-bind="customersBind"
            >
              <el-option v-for="c in displayedBranchCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.branch_code" />
            </el-select>
          </el-form-item>
          <el-form-item label="備註">
            <el-input v-model="form.remark" type="textarea" :rows="1" />
          </el-form-item>
        </div>

        <!-- 訂貨明細 -->
        <div class="section-title">訂貨明細</div>
        <SizeQtyTable
          v-model="form.items"
          v-model:active-index="activeItemIndex"
          type="order"
          :brand-id="form.brand_id"
          :customer-id="form.customer_id"
          :ship-store="form.order_store"
          :shipped-map="orderShippedMap"
          :customer-outstanding-map="customerOutstandingMap"
          :tax-rate="form.tax_rate"
          :tax-mode="form.tax_mode"
        />

        <!-- 底部摘要 -->
        <div class="order-footer">
          <!-- Row 1 -->
          <div class="footer-cell">
            品名規格: <b>{{ summaryNameSpec || '-' }}</b>
          </div>
          <div class="footer-cell">
            客戶貨號: <b>{{ summaryClientGoodID || '-' }}</b>
          </div>
          <div class="footer-cell">
            合計數量: <b>{{ summaryTotalQty }}</b>
          </div>
          <div class="footer-cell">
            合計金額: <b>{{ summaryTotalAmount }}</b>
          </div>
          <!-- Row 2 -->
          <div class="footer-cell">
            出貨單號: <b>{{ summaryShipmentNos || '-' }}</b>
          </div>
          <div class="footer-cell">
            <el-radio-group v-model="form.tax_mode" size="small">
              <el-radio :value="1">含稅</el-radio>
              <el-radio :value="2">應稅</el-radio>
            </el-radio-group>
          </div>
          <div class="footer-cell">
            稅金%數: <el-input-number v-model="form.tax_rate" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
          </div>
          <div class="footer-cell">
            稅金金額: <b>{{ taxAmount }}</b>
          </div>
          <!-- Row 3 -->
          <div class="footer-cell"></div>
          <div class="footer-cell"></div>
          <div class="footer-cell"></div>
          <div class="footer-cell">
            合計金額: <b>{{ totalWithTax }}</b>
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
            <el-button @click="showDialog = false">取消</el-button>
            <el-button v-if="!editingId" :loading="submitting" @click="submitForm({ continueMode: true })">儲存並繼續</el-button>
            <el-button type="primary" :loading="submitting" @click="submitForm()">確認</el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.order-footer {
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
.order-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
}
</style>
