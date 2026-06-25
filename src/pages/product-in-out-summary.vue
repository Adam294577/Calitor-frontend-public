<script setup>
import axios from 'axios'
import { getProductInOutSummaryProducts, getProductInOutSummaryDetail } from '@/api/productInOutSummary'
import { today } from '@/utils/date'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { groupDetailRowsByKind } from '@/pages/productInOutSummaryGroup.js'

// === Filter 條件 ===
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterBrandCodeFrom = ref('')
const filterBrandCodeTo = ref('')
const filterCustomerIds = ref([])
const filterDateFrom = ref('')
const filterDateTo = ref(today())
const filterCreatedOnFrom = ref('')
const filterCreatedOnTo = ref('')

// === 客戶下拉 ===
const optionsStore = useOptionsStore()
const { customersBind } = useOptionsBindings()
const customers = computed(() => optionsStore.customers)
const { displayed: displayedCustomers, filterMethod: customerFilterMethod, onVisibleChange: onCustomerVisibleChange } = useCodeQueryFilter(customers)

// 計算種類
const KIND_OPTIONS = [
  { value: 'stock', label: '進貨' },
  { value: 'shipment', label: '出貨' },
  { value: 'retail_sell', label: '銷貨' },
  { value: 'modify', label: '調整' },
  { value: 'transfer_in', label: '調入' },
  { value: 'transfer_out', label: '調出' },
  { value: 'order', label: '訂貨' },
  { value: 'purchase', label: '採購' },
  { value: 'inventory', label: '庫存' },
]
const filterKinds = ref(['stock', 'shipment', 'retail_sell', 'modify', 'transfer_in', 'transfer_out', 'order', 'purchase', 'inventory'])

// === 資料 ===
const activeTab = ref('products')
const productList = ref([])
const productLoading = ref(false)
const productSearched = ref(false)

// 商品型號分頁(前端切頁,避免幾萬筆一次塞 el-table 卡死)
const currentPage = ref(1)
const pageSize = ref(100)
const pagedProductList = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return productList.value.slice(start, start + pageSize.value)
})
function handlePageChange(p) {
  currentPage.value = p
}
function handleSizeChange(s) {
  pageSize.value = s
  currentPage.value = 1
}

const selectedProduct = ref(null)
const detailRows = ref([])
const detailSizeCols = ref([])
const detailLoading = ref(false)

async function handleSearch() {
  if (productLoading.value) return
  productLoading.value = true
  productSearched.value = true
  activeTab.value = 'products'
  selectedProduct.value = null
  detailRows.value = []
  currentPage.value = 1
  try {
    const params = {}
    if (filterModelCodeFrom.value.trim()) params.model_code_from = filterModelCodeFrom.value.trim()
    if (filterModelCodeTo.value.trim()) params.model_code_to = filterModelCodeTo.value.trim()
    if (filterBrandCodeFrom.value.trim()) params.brand_code_from = filterBrandCodeFrom.value.trim()
    if (filterBrandCodeTo.value.trim()) params.brand_code_to = filterBrandCodeTo.value.trim()
    if (filterCustomerIds.value.length) params.customer_ids = filterCustomerIds.value.join(',')
    if (filterCreatedOnFrom.value) params.created_on_from = filterCreatedOnFrom.value
    if (filterCreatedOnTo.value) params.created_on_to = filterCreatedOnTo.value
    if (filterDateFrom.value) params.date_from = filterDateFrom.value
    if (filterDateTo.value) params.date_to = filterDateTo.value
    if (filterKinds.value.length) params.kinds = filterKinds.value.join(',')
    const res = await getProductInOutSummaryProducts(params)
    productList.value = res.Data || []
  } catch (err) {
    if (axios.isCancel(err)) return
    productList.value = []
    ElMessage.error(err.response?.data?.Message || '搜尋失敗')
  } finally {
    productLoading.value = false
  }
}

function handleReset() {
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterBrandCodeFrom.value = ''
  filterBrandCodeTo.value = ''
  filterCustomerIds.value = []
  filterDateFrom.value = ''
  filterDateTo.value = today()
  filterCreatedOnFrom.value = ''
  filterCreatedOnTo.value = ''
  filterKinds.value = ['stock', 'shipment', 'retail_sell', 'modify', 'transfer_in', 'transfer_out', 'order', 'purchase', 'inventory']
  productList.value = []
  productSearched.value = false
  selectedProduct.value = null
  detailRows.value = []
}

async function handleView(row) {
  selectedProduct.value = row
  activeTab.value = 'detail'
  await fetchDetail()
}

async function fetchDetail() {
  if (!selectedProduct.value) return
  if (detailLoading.value) return
  detailLoading.value = true
  // await 前先清空,避免 v-loading overlay 蓋在舊明細上
  detailRows.value = []
  detailSizeCols.value = []
  try {
    const params = { product_id: selectedProduct.value.id }
    if (filterDateFrom.value) params.tx_date_from = filterDateFrom.value
    if (filterDateTo.value) params.tx_date_to = filterDateTo.value
    if (filterCustomerIds.value.length) params.branch_ids = filterCustomerIds.value.join(',')
    if (filterKinds.value.length) params.kinds = filterKinds.value.join(',')
    const res = await getProductInOutSummaryDetail(params)
    detailRows.value = res.Data?.rows || []
    detailSizeCols.value = res.Data?.size_columns || []
    // 依第一列 kind 自動對齊 header,避免只查到庫存時 header 還停在「進貨」
    if (detailRows.value.length && detailRows.value[0].kind) {
      activeKind.value = detailRows.value[0].kind
    }
  } catch (err) {
    if (axios.isCancel(err)) return
    ElMessage.error(err.response?.data?.Message || '載入明細失敗')
  } finally {
    detailLoading.value = false
  }
}

const detailGroupedRows = computed(() => groupDetailRowsByKind(detailRows.value))

function getSizeQty(row, sizeId) {
  if (!row.sizes) return ''
  const v = row.sizes[String(sizeId)]
  return v ? v : ''
}

// === 點選列 → 切換 header ===
const HEADER_MAP = {
  stock: { branch: '進貨庫點', counterparty: '進貨廠商' },
  shipment: { branch: '出貨庫點', counterparty: '出貨客戶' },
  retail_sell: { branch: '銷貨庫點', counterparty: '銷貨客戶' },
  modify: { branch: '調整庫點', counterparty: '調整客戶' },
  transfer_in: { branch: '調入庫點', counterparty: '調出庫點' },
  transfer_out: { branch: '調出庫點', counterparty: '調入庫點' },
  order: { branch: '訂貨庫點', counterparty: '訂貨客戶' },
  purchase: { branch: '採購庫點', counterparty: '採購廠商' },
  inventory: { branch: '庫點', counterparty: '' },
}
const activeKind = ref('stock') // 預設 header
const branchHeader = computed(() => HEADER_MAP[activeKind.value]?.branch || '庫點')
const counterpartyHeader = computed(() => HEADER_MAP[activeKind.value]?.counterparty ?? '進貨廠商')
const activeRowIdx = ref(null)

function onDetailRowClick(row, idx) {
  if (row._type === 'summary') return
  activeRowIdx.value = idx
  if (row.kind) activeKind.value = row.kind
}

// 切換商品時重置 activeKind
watch(selectedProduct, () => {
  activeKind.value = 'stock'
  activeRowIdx.value = null
})
</script>

<template>
  <div class="page-summary">
    <h2 class="page-title">商品進出簡表</h2>

    <!-- 搜尋區 -->
    <el-card shadow="never" class="filter-card">
      <!-- 第 1 排:商品 / 品牌 / 日期 -->
      <el-row :gutter="12" class="filter-row">
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">商品區間</span>
            <div class="range-input">
              <el-input v-model="filterModelCodeFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterModelCodeTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">品牌區間</span>
            <div class="range-input">
              <el-input v-model="filterBrandCodeFrom" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterBrandCodeTo" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">日期區間</span>
            <div class="range-input">
              <el-input v-model="filterDateFrom" placeholder="起 YYYYMMDD" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterDateTo" placeholder="迄 YYYYMMDD" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
      </el-row>
      <!-- 第 2 排:客戶 / 建檔日 -->
      <el-row :gutter="12" class="filter-row">
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">客戶</span>
            <el-select
              v-model="filterCustomerIds"
              placeholder="全部"
              clearable
              filterable
              multiple
              collapse-tags
              collapse-tags-tooltip
              :filter-method="customerFilterMethod"
              @visible-change="onCustomerVisibleChange"
              v-bind="customersBind"
            >
              <el-option v-for="c in displayedCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.id" />
            </el-select>
          </div>
        </el-col>
        <el-col :span="8">
          <div class="filter-item">
            <span class="filter-label">建檔日區間</span>
            <div class="range-input">
              <el-input v-model="filterCreatedOnFrom" placeholder="起 YYYYMMDD" clearable @keyup.enter="handleSearch" />
              <span class="range-sep">~</span>
              <el-input v-model="filterCreatedOnTo" placeholder="迄 YYYYMMDD" clearable @keyup.enter="handleSearch" />
            </div>
          </div>
        </el-col>
        <el-col :span="8" />
      </el-row>

      <div class="filter-row kind-action-row">
        <div class="kind-group">
          <span class="filter-label inline">計算種類</span>
          <el-checkbox-group v-model="filterKinds">
            <el-checkbox v-for="k in KIND_OPTIONS" :key="k.value" :value="k.value">{{ k.label }}</el-checkbox>
          </el-checkbox-group>
        </div>
        <div class="kind-actions">
          <el-button type="primary" @click="handleSearch">搜尋</el-button>
          <el-button @click="handleReset">重設</el-button>
        </div>
      </div>
    </el-card>

    <!-- Tabs -->
    <el-tabs v-model="activeTab" class="result-tabs">
      <!-- Tab 1: 商品型號 -->
      <el-tab-pane label="商品型號" name="products">
        <div class="table-meta">共 {{ productList.length }} 筆</div>
        <el-table
          v-if="productSearched"
          v-loading="productLoading"
          :data="pagedProductList"
          stripe
          highlight-current-row
          class="clickable-table"
          @row-click="handleView"
        >
          <el-table-column prop="model_code" label="商品型號" width="180" sortable />
          <el-table-column prop="name_spec" label="品名規格" min-width="200" />
          <el-table-column label="廠商" width="240">
            <template #default="{ row }">{{ row.vendor_code ? `${row.vendor_code} - ${row.vendor_name}` : row.vendor_name }}</template>
          </el-table-column>
          <el-table-column prop="created_on" label="建檔日" width="120" sortable />
        </el-table>
        <div v-if="productSearched && productList.length" class="mt-4 flex justify-end">
          <el-pagination
            v-model:current-page="currentPage"
            v-model:page-size="pageSize"
            :total="productList.length"
            :page-sizes="[50, 100, 200, 500]"
            layout="total, sizes, prev, pager, next"
            @current-change="handlePageChange"
            @size-change="handleSizeChange"
          />
        </div>
        <el-empty v-if="!productSearched" description="請設定條件後按搜尋" />
      </el-tab-pane>

      <!-- Tab 2: 商品進出明細 -->
      <el-tab-pane label="商品進出明細" name="detail">
        <div v-if="!selectedProduct" class="empty-tip">
          <el-empty description="請先在「商品型號」分頁點選商品" />
        </div>
        <template v-else>
          <div class="detail-header">
            <span class="detail-title">{{ selectedProduct.model_code }} / {{ selectedProduct.name_spec }}</span>
            <span class="detail-vendor">{{ selectedProduct.vendor_name }}</span>
          </div>
          <div
            v-loading="detailLoading"
            element-loading-text="搜尋中…"
            class="detail-table-wrapper"
            :class="{ 'detail-table-wrapper--loading': detailLoading && !detailRows.length }"
          >
            <table v-if="detailRows.length" class="detail-table">
              <thead>
                <tr>
                  <th class="col-kind">種類</th>
                  <th class="col-doc">單號</th>
                  <th class="col-branch">{{ branchHeader }}</th>
                  <th v-for="sc in detailSizeCols" :key="sc.id" class="col-size">{{ sc.label }}</th>
                  <th class="col-total">合計</th>
                  <th class="col-num">{{ activeKind === 'inventory' ? '' : '進價' }}</th>
                  <th class="col-vendor">{{ counterpartyHeader }}</th>
                  <th class="col-date">{{ activeKind === 'inventory' ? '' : '日期' }}</th>
                  <th class="col-date">{{ activeKind === 'inventory' ? '' : '異動日期' }}</th>
                  <th class="col-user">{{ activeKind === 'inventory' ? '' : '異動人' }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, idx) in detailGroupedRows"
                  :key="idx"
                  :class="{
                    'row-summary': row._type === 'summary',
                    'row-return': row._type === 'data' && row.is_return,
                    'row-active': activeRowIdx === idx,
                  }"
                  @click="onDetailRowClick(row, idx)"
                >
                  <td class="col-kind">{{ row._type === 'data' && row.is_return ? `${row.kind_label}(退)` : row.kind_label }}</td>
                  <td class="col-doc">{{ row._type === 'summary' ? `${row.kind_label}合計` : row.doc_no }}</td>
                  <td class="col-branch">{{ row._type === 'summary' ? '' : row.branch_name || row.branch_code }}</td>
                  <td v-for="sc in detailSizeCols" :key="`s-${idx}-${sc.id}`" class="col-size">{{ getSizeQty(row, sc.id) }}</td>
                  <td class="col-total">{{ row.total_qty || '' }}</td>
                  <td class="col-num">{{ row._type === 'summary' || row.kind === 'inventory' ? '' : Math.round(Number(row.unit_price)) || '' }}</td>
                  <td class="col-vendor">
                    {{ row._type === 'summary' || row.kind === 'inventory' ? '' : [row.vendor_code, row.vendor_name].filter(Boolean).join(' - ') }}
                  </td>
                  <td class="col-date">{{ row._type === 'summary' || row.kind === 'inventory' ? '' : row.doc_date }}</td>
                  <td class="col-date">{{ row._type === 'summary' || row.kind === 'inventory' ? '' : row.modified_date }}</td>
                  <td class="col-user">{{ row._type === 'summary' || row.kind === 'inventory' ? '' : row.modified_by }}</td>
                </tr>
              </tbody>
            </table>
            <el-empty v-else-if="!detailLoading" description="此商品在條件範圍內無異動資料" />
          </div>
        </template>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.page-summary {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.filter-card {
  margin-bottom: 12px;
  flex-shrink: 0;
}
.filter-card :deep(.el-card__body) {
  padding: 12px 16px;
}
.filter-card :deep(.filter-row) {
  margin-bottom: 12px;
}
.filter-card :deep(.filter-row:last-child) {
  margin-bottom: 0;
}
.filter-item {
  display: flex;
  align-items: center;
  gap: 8px;
}
.filter-item :deep(.el-select),
.filter-item :deep(.el-input) {
  flex: 1;
  min-width: 0;
}
.filter-label {
  color: #606266;
  white-space: nowrap;
  flex-shrink: 0;
}
.range-input {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.range-input :deep(.el-input) {
  flex: 1;
  min-width: 0;
}
.range-sep {
  color: #999;
}
.w-full {
  width: 100%;
}
.filter-label.inline {
  margin: 0 8px 0 0;
}
.kind-action-row {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.kind-group {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}
.kind-group :deep(.el-checkbox) {
  margin-right: 10px;
}
.kind-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.result-tabs {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.result-tabs :deep(.el-tabs__content) {
  flex: 1;
  overflow: hidden;
}
.result-tabs :deep(.el-tab-pane) {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.table-meta {
  margin: 4px 0 8px;
  font-size: 13px;
  color: #666;
}

.empty-tip {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
}
.clickable-table :deep(tbody tr) {
  cursor: pointer;
}

.detail-header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 8px 12px;
  background: #f5f7fa;
  border-radius: 4px;
  margin-bottom: 8px;
  flex-shrink: 0;
}
.detail-title {
  font-weight: 600;
  font-size: 14px;
}
.detail-vendor {
  color: #666;
  font-size: 13px;
}

.detail-table-wrapper {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  position: relative;
}
.detail-table-wrapper--loading {
  min-height: 200px;
}
.detail-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 13px;
  white-space: nowrap;
}
.detail-table th,
.detail-table td {
  padding: 6px 8px;
  border: 1px solid #e8e8e8;
  text-align: center;
}
.detail-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #fafafa;
  font-weight: 600;
  box-shadow: 0 1px 0 #e8e8e8;
}
.detail-table .row-summary td {
  background: #c6f0c6;
  font-weight: 600;
}
.detail-table .row-return td {
  background: #fde2e2;
}
.detail-table tbody tr {
  cursor: pointer;
}
.detail-table tbody tr:hover td {
  background: #f5f7fa;
}
.detail-table tbody tr.row-summary:hover td {
  background: #c6f0c6;
}
.detail-table tbody tr.row-return:hover td {
  background: #fbd0d0;
}
.detail-table tbody tr.row-active td {
  background: #ecf5ff;
}
.detail-table tbody tr.row-active.row-summary td {
  background: #c6f0c6;
}
.detail-table tbody tr.row-active.row-return td {
  background: #f5c5c5;
}
.col-kind {
  min-width: 56px;
}
.col-doc {
  min-width: 130px;
  text-align: left;
}
.col-branch {
  min-width: 90px;
}
.col-size {
  min-width: 38px;
}
.col-total {
  min-width: 50px;
  font-weight: 600;
}
.col-num {
  min-width: 60px;
  text-align: right;
}
.col-vendor {
  min-width: 90px;
}
.col-date {
  min-width: 86px;
}
.col-user {
  min-width: 60px;
}
</style>
