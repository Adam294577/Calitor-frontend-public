<script setup>
import {
  getPurchases,
  getPurchase,
  createPurchase,
  updatePurchase,
  deletePurchase,
  stopPurchase,
  getVendorPurchaseOutstandingMap,
} from '@/api/purchase'
import { today } from '@/utils/date'
import { sortItemsByModelCode } from '@/utils/modelCodeSort'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useRowNavigator } from '@/hooks/useRowNavigator'
import { useAuthStore } from '@/stores/useAuthStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import SizeQtyTable from '@/components/SizeQtyTable.vue'

const authStore = useAuthStore()
const optionsStore = useOptionsStore()
const { customersBind, vendorsBind, adminsBind, currenciesBind } = useOptionsBindings()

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

// === 下拉選項（從 store 取得） ===
const customers = computed(() => optionsStore.customers)
const vendors = computed(() => optionsStore.vendors)
// 廠商下拉:code 前綴優先,輸入 54 時 540/541 排在 054/154 前
const { displayed: displayedVendors, filterMethod: vendorFilterMethod, onVisibleChange: onVendorVisibleChange } = useCodeQueryFilter(vendors)
const admins = computed(() => optionsStore.admins)
const currencies = computed(() => optionsStore.currencies)
// 下拉只顯示啟用中的幣別;若 form 已選的是停用後的幣別,仍保留出現避免變空白
const activeCurrencies = computed(() => {
  const list = currencies.value.filter((c) => c.is_active !== false)
  const cur = form.value?.currency_code
  if (cur && !list.some((c) => c.code === cur)) {
    const stale = currencies.value.find((c) => c.code === cur)
    if (stale) return [...list, stale]
  }
  return list
})

// 庫點：只顯示有 branch_code 的客戶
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
    const res = await getPurchases(params)
    items.value = res.Data || []
    total.value = res.Total || 0
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入採購單失敗')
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

useDialogBodyLock(showDialog)

const { hasPrev, hasNext, goPrev, goNext } = useRowNavigator({
  items,
  editingId,
  openEdit: (row) => openEdit(row),
})

// 編輯模式下「儲存後不關閉」勾選狀態,預設打勾
const keepOpenAfterSave = ref(true)

const emptyForm = () => ({
  purchase_date: today(),
  customer_id: null,
  vendor_id: null,
  fill_person_id: authStore.user?.id || null,
  deal_mode: 1,
  currency_code: 'RMB',
  confirmation_date: '',
  remark: '',
  tax_mode: 1,
  tax_rate: 5,
  items: [],
})

const form = ref(emptyForm())

// 已進貨數量 map（保留供 SizeQtyTable 自動綁單等其他用途）
const purchaseDeliveredMap = ref({})
// 此廠商跨單對所有型號的「總未交量」(productID-sizeOptionID -> qty)
const vendorOutstandingMap = ref({})
// 編輯模式下，是否允許切換採購庫點／廠商（後端依本單是否已有進貨紀錄判斷）
const canChangeParty = ref(true)

// 編輯模式排除自身（editingId）—— 顯示用的數量會由 SizeQtyTable 從 form 內疊加，避免雙重計算
async function fetchVendorOutstandingMap(vendorId) {
  if (!vendorId) {
    vendorOutstandingMap.value = {}
    return
  }
  try {
    const res = await getVendorPurchaseOutstandingMap(vendorId, editingId.value || undefined)
    vendorOutstandingMap.value = res.Data?.vendor_outstanding || {}
  } catch {
    vendorOutstandingMap.value = {}
  }
}

const rules = {
  purchase_date: [{ required: true, message: '請選擇日期', trigger: 'blur' }],
  customer_id: [{ required: true, message: '請選擇庫點', trigger: 'change' }],
  vendor_id: [{ required: true, message: '請選擇廠商', trigger: 'change' }],
}

// 切換廠商：明細沿用，由使用者自行確認是否需要調整
function onVendorChange(val) {
  form.value.vendor_id = val
  // 廠商切換 → 重抓「此廠商總未交量」map
  fetchVendorOutstandingMap(val)
}

// 切換採購庫點：明細沿用，由使用者自行確認是否需要調整
function onCustomerChange(val) {
  form.value.customer_id = val
}

const editingCustomerLabel = ref('')
const editingVendorLabel = ref('')

async function openCreate({ keepDialogOpen = false } = {}) {
  if (dialogLoading.value) return
  dialogTitle.value = '新增採購單'
  editingId.value = null
  form.value = emptyForm()
  editingCustomerLabel.value = ''
  editingVendorLabel.value = ''
  canChangeParty.value = true
  purchaseDeliveredMap.value = {}
  vendorOutstandingMap.value = {}
  activeItemIndex.value = null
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
  dialogTitle.value = '修改採購單'
  editingId.value = row.id
  form.value = emptyForm()
  activeItemIndex.value = null // 上/下筆切換時也要清,避免父層持有上一筆的選中索引
  purchaseDeliveredMap.value = {}
  vendorOutstandingMap.value = {}
  showDialog.value = true
  dialogLoading.value = true
  try {
    const [, res] = await Promise.all([loadOptions(), getPurchase(row.id)])
    const data = res.Data || {}
    const d = data.purchase || data
    const cust = d.customer || row.customer
    const vend = d.vendor || row.vendor
    editingCustomerLabel.value = cust ? `${cust.code} ${cust.name}` : `客戶 #${d.customer_id}`
    editingVendorLabel.value = vend ? `${vend.code} ${vend.name}` : `廠商 #${d.vendor_id}`
    canChangeParty.value = data.can_change_party !== false
    purchaseDeliveredMap.value = data.delivered || {}
    vendorOutstandingMap.value = data.vendor_outstanding || {}
    form.value = {
      purchase_date: d.purchase_date,
      customer_id: d.customer_id,
      vendor_id: d.vendor_id,
      fill_person_id: d.fill_person_id,
      deal_mode: d.deal_mode,
      currency_code: d.currency_code || 'RMB',
      confirmation_date: d.confirmation_date || '',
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

        return {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          item_order: item.item_order,
          advice_price: item.advice_price,
          discount: item.discount,
          purchase_price: item.purchase_price,
          non_tax_price: item.non_tax_price,
          supplement: item.supplement || 0,
          expected_date: item.expected_date || '',
          cancel_flag: item.cancel_flag >= 2 ? 2 : 1,
          sizes: options.map((o) => ({ size_option_id: o.id, qty: sizeQty[o.id] || 0 })),
          _sizeOptions: options,
          _sizeGroups: groups,
          _product: item.product,
          _sizeQty: sizeQty,
          _purchaseItemId: item.id,
          _isStopped: item.cancel_flag >= 2,
        }
      }),
    }
    // 舊資料的 item_order 可能不是自然序,開啟視窗時也排一次,
    // 讓畫面立刻顯示與報表/列印一致的順序。
    form.value.items = sortItemsByModelCode(form.value.items)
  } catch (err) {
    ElMessage.error('載入採購單失敗')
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

  // 檢查明細列狀態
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

  // 組裝送出資料（移除前端暫存欄位）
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
        purchase_price: item.purchase_price,
        non_tax_price: item.non_tax_price,
        supplement: item.supplement,
        expected_date: item.expected_date,
        cancel_flag: item.cancel_flag || 1,
        sizes: (item.sizes || []).filter((s) => s.qty > 0),
      })),
  }

  submitting.value = true
  try {
    if (editingId.value) {
      await updatePurchase(editingId.value, payload)
      ElMessage.success('更新成功')
    } else {
      await createPurchase(payload)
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
  await ElMessageBox.confirm(`確定要刪除採購單「${row.purchase_no}」嗎？`, '確認', { type: 'warning' })
  try {
    await deletePurchase(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '刪除失敗')
  }
}

async function handleStop(row) {
  try {
    await ElMessageBox.confirm(`確定要停交「${row.purchase_no}」嗎？停交後所有明細將無法修改，進貨也不再顯示此採購單的明細。`, '確認停交', {
      type: 'warning',
    })
  } catch {
    return // 使用者取消
  }
  try {
    await stopPurchase(row.id)
    ElMessage.success('停交成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '停交失敗')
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

// 品名規格：依 active 列顯示
const summaryNameSpec = computed(() => {
  if (activeItemIndex.value === null) return '-'
  const item = form.value.items[activeItemIndex.value]
  if (!item?._product) return '-'
  return item._product.name_spec || item._product.model_code
})

// 合計數量/金額：所有明細合計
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

const taxAmount = computed(() => {
  if (form.value.tax_mode === 1) return 0 // 含稅不另計
  return Math.round((summaryTotalAmount.value * (form.value.tax_rate || 0)) / 100)
})

// 自動同步稅金到 form
watch(taxAmount, (v) => {
  form.value.tax_amount = v
})

const totalWithTax = computed(() => summaryTotalAmount.value + taxAmount.value)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">廠商採購作業</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增採購單
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap gap-3">
        <el-input v-model="search" placeholder="搜尋採購單號..." clearable :disabled="loading" style="width: 220px" @keydown.enter.prevent="doSearch">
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
        <el-table-column prop="purchase_no" label="採購單號" width="200" sortable />
        <el-table-column label="採購日期" width="120" sortable prop="purchase_date">
          <template #default="{ row }">{{ row.purchase_date }}</template>
        </el-table-column>
        <el-table-column label="採購庫點" width="160">
          <template #default="{ row }">{{ row.customer ? `${row.customer.code} ${row.customer.name}` : '' }}</template>
        </el-table-column>
        <el-table-column label="廠商代號" width="100">
          <template #default="{ row }">{{ row.vendor?.code || '' }}</template>
        </el-table-column>
        <el-table-column label="廠商名稱" min-width="160">
          <template #default="{ row }">{{ row.vendor?.name || '' }}</template>
        </el-table-column>
        <el-table-column label="交易方式" width="80">
          <template #default="{ row }">{{ row.deal_mode === 1 ? '買斷' : '寄賣' }}</template>
        </el-table-column>
        <!-- 交貨狀態因舊資料遷移後顯示不準，暫時隱藏
        <el-table-column label="交貨狀態" width="100">
          <template #default="{ row }">
            <el-tag :type="deliveryStatusMap[row.delivery_status]?.type || 'info'" size="small">
              {{ deliveryStatusMap[row.delivery_status]?.label || '未交' }}
            </el-tag>
          </template>
        </el-table-column>
        -->
        <el-table-column label="操作" width="280">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-button type="warning" plain :disabled="row.delivery_status >= 2 || row.is_stopped" @click="handleStop(row)">停交</el-button>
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
      class="crud-dialog purchase-dialog"
      :destroy-on-close="true"
      @open="onDialogOpen"
    >
      <template #header>
        <div style="display: flex; align-items: center; gap: 16px">
          <span>{{ dialogTitle }}</span>
          <span v-if="editingId" class="font-600" style="color: var(--el-color-primary)">{{
            items.find((i) => i.id === editingId)?.purchase_no
          }}</span>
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
          <el-form-item label="採購日期" prop="purchase_date">
            <el-input v-model="form.purchase_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="填單助理">
            <el-select v-model="form.fill_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item v-if="activeCurrencies.length" label="幣別">
            <el-select v-model="form.currency_code" placeholder="請選擇" clearable filterable v-bind="currenciesBind">
              <el-option v-for="c in activeCurrencies" :key="c.id" :label="c.code" :value="c.code" />
            </el-select>
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="採購庫點" prop="customer_id">
            <el-tooltip v-if="editingId && !canChangeParty" content="本單已有進貨紀錄，無法更換採購庫點" placement="top">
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
          <el-form-item label="廠商" prop="vendor_id">
            <el-tooltip v-if="editingId && !canChangeParty" content="本單已有進貨紀錄，無法更換廠商" placement="top">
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
          <el-form-item label="交易方式">
            <el-radio-group v-model="form.deal_mode">
              <el-radio :value="1">買斷</el-radio>
              <el-radio :value="2">寄賣</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="確認日期">
            <el-input v-model="form.confirmation_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="備註" style="grid-column: span 2">
            <el-input v-model="form.remark" type="textarea" :rows="1" />
          </el-form-item>
        </div>

        <!-- 採購明細 -->
        <div class="section-title">採購明細</div>
        <SizeQtyTable
          v-model="form.items"
          v-model:active-index="activeItemIndex"
          type="purchase"
          :vendor-id="form.vendor_id"
          :currency-code="form.currency_code"
          :currencies="currencies"
          :purchase-date="form.purchase_date"
          :delivered-map="purchaseDeliveredMap"
          :vendor-outstanding-map="vendorOutstandingMap"
        />

        <!-- 底部摘要 (4 欄 grid，對照舊系統佈局) -->
        <div class="purchase-footer">
          <!-- Row 1 -->
          <div class="footer-cell footer-span2">
            品名規格: <b>{{ summaryNameSpec || '-' }}</b>
          </div>
          <div class="footer-cell">
            合計數量: <b>{{ summaryTotalQty }}</b>
          </div>
          <div class="footer-cell">
            合計金額: <b>{{ summaryTotalAmount.toFixed(0) }}</b>
          </div>
          <!-- Row 2 -->
          <div class="footer-cell"></div>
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
            合計金額: <b>{{ totalWithTax.toFixed(0) }}</b>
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
.purchase-footer {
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
.footer-span2 {
  grid-column: span 2;
}
</style>

<style>
/* 採購單 dialog 需要更大寬度 */
.purchase-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
}
</style>
