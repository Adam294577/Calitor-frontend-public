<script setup>
import { getInventory } from '@/api/inventory'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { getProductBrands, getProductCategories } from '@/api/masterData'
import { buildInventoryC411Aoa } from '@/utils/inventoryExcel'
import { useExcelExport } from '@/hooks/useExcelExport'

const exportExcel = useExcelExport()

const optionsStore = useOptionsStore()
const { customersBind, vendorsBind } = useOptionsBindings()

// === 篩選條件 ===
const filterBrandIds = ref([])
const filterModelCodeFrom = ref('')
const filterModelCodeTo = ref('')
const filterCustomerIds = ref([])
const filterVendorIds = ref([])
const filterCreatedFrom = ref('')
const filterCreatedTo = ref('')
const filterCategoryIds = ref({ 1: null, 2: null, 3: null, 4: null, 5: null })

// === 下拉選項 ===
const customerOptions = computed(() => (optionsStore.customers || []).filter((c) => c.branch_code))

// 庫點下拉:code 前綴優先
const {
  displayed: displayedCustomerOptions,
  filterMethod: customerFilterMethod,
  onVisibleChange: onCustomerVisibleChange,
} = useCodeQueryFilter(customerOptions)
const vendorOptions = computed(() => optionsStore.vendors || [])
// 廠商下拉:code 前綴優先,輸入 54 時 540/541 排在 054/154 前
const { displayed: displayedVendors, filterMethod: vendorFilterMethod, onVisibleChange: onVendorVisibleChange } = useCodeQueryFilter(vendorOptions)
const brandOptions = ref([])
const categoryLists = ref({ 1: [], 2: [], 3: [], 4: [], 5: [] })

// === 資料 ===
const searched = ref(false)
const loading = ref(false)
const allRows = ref([]) // 後端一次回全部,直接滾動顯示不分頁
const summary = ref({ total_qty: 0, sizes: {} })
const tableWrapperRef = ref(null)

// 上次搜尋成功時的篩選 snapshot,匯出時用這個(避免改 UI 沒重搜就匯出造成條件 / 結果不一致)
const lastFilters = ref(null)
function snapshotFilters() {
  return {
    brandIds: [...filterBrandIds.value],
    modelCodeFrom: filterModelCodeFrom.value,
    modelCodeTo: filterModelCodeTo.value,
    customerIds: [...filterCustomerIds.value],
    vendorIds: [...filterVendorIds.value],
    createdFrom: filterCreatedFrom.value,
    createdTo: filterCreatedTo.value,
    categoryIds: { ...filterCategoryIds.value },
  }
}

// === 檢視模式:明細 / 彙總 ===
// detail: 每一列 = (商品型號 × 庫點)
// summary: 同商品型號跨庫點合併成一列,total_qty 與 sizes 加總
const viewMode = ref('summary')

// 彙總列:以 model_code + size_group_code 為 key,跨庫點加總 qty
const aggregatedRows = computed(() => {
  const map = new Map()
  for (const r of allRows.value) {
    const key = `${r.model_code}__${r.size_group_code || ''}`
    let agg = map.get(key)
    if (!agg) {
      agg = {
        model_code: r.model_code,
        name_spec: r.name_spec,
        customer_short_name: '全部',
        size_group_code: r.size_group_code,
        cost_start: r.cost_start,
        wholesale_tax_incl: r.wholesale_tax_incl,
        msrp: r.msrp,
        created_on: r.created_on,
        size_options: r.size_options || [],
        sizes: {},
        total_qty: 0,
        _customerSet: new Set(),
      }
      map.set(key, agg)
    }
    agg.total_qty += Number(r.total_qty || 0)
    for (const o of r.size_options || []) {
      const k = String(o.id)
      agg.sizes[k] = (agg.sizes[k] || 0) + Number(r.sizes?.[k] || 0)
    }
    if (r.customer_short_name) agg._customerSet.add(r.customer_short_name)
  }
  // 只有單一庫點時直接顯示該庫點名稱,多庫點才顯示「全部」
  const list = []
  for (const agg of map.values()) {
    if (agg._customerSet.size === 1) {
      agg.customer_short_name = [...agg._customerSet][0]
    }
    delete agg._customerSet
    list.push(agg)
  }
  return list
})

const rows = computed(() => (viewMode.value === 'summary' ? aggregatedRows.value : allRows.value))
const total = computed(() => rows.value.length)

// === Active row（決定尺碼欄 header）===
const activeRowIndex = ref(null)

const MIN_SIZE_COLS = 16

// active 列的尺碼選項，決定 header
const activeSizeOptions = computed(() => {
  if (activeRowIndex.value === null || !rows.value[activeRowIndex.value]) return []
  return rows.value[activeRowIndex.value].size_options || []
})

// 實際顯示的欄數：至少 16，超過就自動展開
const sizeColCount = computed(() => Math.max(MIN_SIZE_COLS, activeSizeOptions.value.length))

function onRowClick(row, idx) {
  activeRowIndex.value = idx
}

// row key:以 model_code + size_group_code 識別同一商品,跨模式對應
function rowKey(r) {
  return r ? `${r.model_code}__${r.size_group_code || ''}` : ''
}

// 把 active row 捲到可視範圍中央
function scrollActiveRowIntoView() {
  const idx = activeRowIndex.value
  if (idx == null) return
  const wrapper = tableWrapperRef.value
  if (!wrapper) return
  const tbody = wrapper.querySelector('tbody')
  const tr = tbody?.children?.[idx]
  if (!tr) return
  const thead = wrapper.querySelector('thead')
  const headerH = thead?.offsetHeight || 0
  wrapper.scrollTop = tr.offsetTop - headerH - (wrapper.clientHeight - headerH - tr.offsetHeight) / 2
}

// 切換檢視模式:active row 跟到同型號的列、滾動位置也對應過去
// tab-change 在 v-model 更新後觸發,此時 rows 已是新模式;
// 用「另一邊」的列表反推切換前的 active row,再到新列表找同 key 的位置。
function onViewModeChange(newName) {
  const oldRows = newName === 'detail' ? aggregatedRows.value : allRows.value
  const oldKey = activeRowIndex.value != null ? rowKey(oldRows[activeRowIndex.value]) : ''
  const newRows = rows.value
  let newIdx = 0
  if (oldKey) {
    const found = newRows.findIndex((r) => rowKey(r) === oldKey)
    if (found >= 0) newIdx = found
  }
  activeRowIndex.value = newRows.length > 0 ? newIdx : null
  nextTick(() => scrollActiveRowIntoView())
}

// 取得某列在第 colIdx 欄的數量
// 用該列自己的 size_options[colIdx]，qty 不會因為 active row 段碼切換而位移
// （header 跟著 active 列變，但每列的數字永遠停在自己段碼對應的固定格）
function getSizeQty(row, colIdx) {
  const rowOpt = (row.size_options || [])[colIdx]
  if (!rowOpt) return ''
  return row.sizes[String(rowOpt.id)] || ''
}

async function loadOptions() {
  const [, brandRes, ...catResults] = await Promise.allSettled([
    optionsStore.load(),
    getProductBrands({ page_size: 9999 }),
    getProductCategories(1),
    getProductCategories(2),
    getProductCategories(3),
    getProductCategories(4),
    getProductCategories(5),
  ])
  if (brandRes.status === 'fulfilled') brandOptions.value = brandRes.value.Data || []
  for (let i = 0; i < 5; i++) {
    if (catResults[i].status === 'fulfilled') categoryLists.value[i + 1] = catResults[i].value.Data || []
  }
}

async function fetchData() {
  if (loading.value) return
  searched.value = true
  loading.value = true
  activeRowIndex.value = null
  try {
    const params = {}
    if (filterCustomerIds.value.length) params.customer_ids = filterCustomerIds.value.join(',')
    if (filterBrandIds.value.length) params.brand_ids = filterBrandIds.value.join(',')
    if (filterModelCodeFrom.value.trim()) params.model_code_from = filterModelCodeFrom.value.trim()
    if (filterModelCodeTo.value.trim()) params.model_code_to = filterModelCodeTo.value.trim()
    if (filterVendorIds.value.length) params.vendor_ids = filterVendorIds.value.join(',')
    if (filterCreatedFrom.value) params.created_from = filterCreatedFrom.value
    if (filterCreatedTo.value) params.created_to = filterCreatedTo.value
    for (let i = 1; i <= 5; i++) {
      if (filterCategoryIds.value[i]) params[`category${i}_id`] = filterCategoryIds.value[i]
    }

    const res = await getInventory(params)
    const data = res.Data || {}
    allRows.value = data.rows || []
    summary.value = data.summary || { total_qty: 0, sizes: {} }
    lastFilters.value = snapshotFilters()

    // 預設 active 第一列
    if (rows.value.length > 0) activeRowIndex.value = 0

    // 搜尋後把表格捲回最上方,避免停留在前一次的捲動位置
    nextTick(() => {
      if (tableWrapperRef.value) tableWrapperRef.value.scrollTop = 0
    })
  } catch (err) {
    allRows.value = []
    summary.value = { total_qty: 0, sizes: {} }
    ElMessage.error(err.response?.data?.Message || '載入庫存資料失敗')
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  fetchData()
}

function handleReset() {
  filterBrandIds.value = []
  filterModelCodeFrom.value = ''
  filterModelCodeTo.value = ''
  filterVendorIds.value = []
  filterCreatedFrom.value = ''
  filterCreatedTo.value = ''
  filterCategoryIds.value = { 1: null, 2: null, 3: null, 4: null, 5: null }
  filterCustomerIds.value = []
  allRows.value = []
  summary.value = { total_qty: 0, sizes: {} }
  searched.value = false
  lastFilters.value = null
}

// === 合計列（後端全資料合計）===
// total_qty：用 backend summary.total_qty（全資料、跨段碼加總），不因 active row 切換而變動。
// sizes：仍依 active row 的 size_group_code 過濾，因為鞋碼 (36/37/38) 與衣碼 (S/M/L)
//        共用 sort_order=1 會混加，size 欄位的合計必須限同段碼才有意義（規範 #2）。
const activeGroupSummary = computed(() => {
  const idx = activeRowIndex.value
  const activeRow = idx != null ? rows.value[idx] : rows.value[0]
  if (!activeRow) return { total_qty: Number(summary.value.total_qty || 0), sizes: {} }
  const groupCode = activeRow.size_group_code
  const sizes = {}
  // 彙總模式下 rows 已經跨庫點合計,直接用 rows 避免重複加總
  const source = viewMode.value === 'summary' ? rows.value : allRows.value
  for (const r of source) {
    if (r.size_group_code !== groupCode) continue
    for (const o of r.size_options || []) {
      const k = String(o.id)
      sizes[k] = (sizes[k] || 0) + Number(r.sizes?.[k] || 0)
    }
  }
  return { total_qty: Number(summary.value.total_qty || 0), sizes }
})
const summaryTotalQty = computed(() => activeGroupSummary.value.total_qty)

function getSizeSummary(colIdx) {
  const opt = activeSizeOptions.value[colIdx]
  if (!opt) return ''
  return activeGroupSummary.value.sizes[String(opt.id)] || ''
}

// === 匯出 Excel(同舊 C411 庫存明細查詢(總計) 格式,去掉 折扣/特價) ===
// 可選欄位 (建檔日 / 成本 / 批價) 預設全勾,使用者可在對話框內取消
const exportDialogVisible = ref(false)
const exportShow = reactive({ nameSpec: true, createdOn: true, cost: true, wholesale: true })

function handleExport() {
  if (!allRows.value.length) {
    ElMessage.warning('沒有可匯出的資料')
    return
  }
  exportDialogVisible.value = true
}

// 搜尋條件摘要 helpers
function formatYmd(s) {
  if (!s) return ''
  const m = String(s).match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!m) return s
  return `${m[1]}/${m[2]}/${m[3]}`
}
function customerNameOf(id) {
  const c = customerOptions.value.find((x) => x.id === id)
  if (!c) return ''
  return c.code ? `${c.code} ${c.short_name || c.name}` : c.short_name || c.name
}
function vendorNameOf(id) {
  const v = vendorOptions.value.find((x) => x.id === id)
  if (!v) return ''
  return v.code ? `${v.code} ${v.short_name || v.name}` : v.short_name || v.name
}
function brandNameOf(id) {
  const b = brandOptions.value.find((x) => x.id === id)
  if (!b) return ''
  return b.code ? `${b.code} - ${b.name}` : b.name
}
function categoryNameOf(level, id) {
  const cat = (categoryLists.value[level] || []).find((c) => c.id === id)
  if (!cat) return ''
  return cat.code ? `${cat.code} - ${cat.name}` : cat.name
}

async function doExport() {
  // 讀「上次搜尋成功時」的 snapshot,避免改 UI 沒重搜就匯出造成條件 / 結果不一致
  const flt = lastFilters.value || snapshotFilters()
  // 多選庫點時不帶 customer (檔名/標題用「庫存明細」/「佳立特有限公司」);只選一個才帶
  const cust = flt.customerIds.length === 1 ? customerOptions.value.find((c) => c.id === flt.customerIds[0]) || null : null
  // 匯出依目前 tab 決定:彙總 tab 送已合併的 rows、明細 tab 送原始 allRows
  const exportRows = viewMode.value === 'summary' ? aggregatedRows.value : allRows.value

  // === 搜尋條件摘要 ===
  // 單選庫點時標題已是該客戶名稱,搜尋條件就不重複寫「庫點」
  const SEP = '    '
  const filterGroups = [
    [
      `商品型號區間:${flt.modelCodeFrom || '—'} ~ ${flt.modelCodeTo || '—'}`,
      `建檔日:${formatYmd(flt.createdFrom) || '—'} ~ ${formatYmd(flt.createdTo) || '—'}`,
    ],
  ]
  if (flt.customerIds.length !== 1) {
    filterGroups.push([`庫點:${flt.customerIds.length ? flt.customerIds.map(customerNameOf).filter(Boolean).join('、') : '全部'}`])
  }
  filterGroups.push([`廠商:${flt.vendorIds.length ? flt.vendorIds.map(vendorNameOf).filter(Boolean).join('、') : '全部'}`])
  filterGroups.push([`品牌:${flt.brandIds.length ? flt.brandIds.map(brandNameOf).filter(Boolean).join('、') : '全部'}`])
  const catSelected = []
  for (let i = 1; i <= 5; i++) {
    if (flt.categoryIds[i]) {
      catSelected.push(`類別${i}:${categoryNameOf(i, flt.categoryIds[i])}`)
    }
  }
  for (let i = 0; i < catSelected.length; i += 2) {
    filterGroups.push(catSelected.slice(i, i + 2))
  }
  const filterLines = filterGroups.map((g) => g.join(SEP))

  const cfg = buildInventoryC411Aoa({
    allRows: exportRows,
    summary: summary.value,
    customer: cust,
    show: {
      nameSpec: exportShow.nameSpec,
      createdOn: exportShow.createdOn,
      cost: exportShow.cost,
      wholesale: exportShow.wholesale,
    },
    filterLines,
  })
  await exportExcel(cfg.aoa, cfg.fileName, {
    sheetName: cfg.sheetName,
    merges: cfg.merges,
    colWidths: cfg.colWidths,
    freeze: cfg.freeze,
    rowStyles: cfg.rowStyles,
  })
  exportDialogVisible.value = false
}

onMounted(() => {
  loadOptions()
})
</script>

<template>
  <div class="page-inventory">
    <h2 class="page-title">庫存明細查詢</h2>

    <!-- 搜尋區 -->
    <el-card shadow="never" class="filter-card">
      <el-row :gutter="16" class="filter-row">
        <el-col :span="3">
          <div class="filter-label">品牌</div>
          <el-select v-model="filterBrandIds" multiple filterable collapse-tags collapse-tags-tooltip placeholder="全部" class="w-full">
            <el-option v-for="b in brandOptions" :key="b.id" :label="`${b.code} - ${b.name}`" :value="b.id" />
          </el-select>
        </el-col>
        <el-col :span="9">
          <div class="filter-label">商品型號</div>
          <div class="date-range">
            <el-input v-model="filterModelCodeFrom" clearable @keyup.enter="handleSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterModelCodeTo" clearable @keyup.enter="handleSearch" />
          </div>
        </el-col>
        <el-col :span="3">
          <div class="filter-label">庫點</div>
          <el-select
            v-model="filterCustomerIds"
            multiple
            collapse-tags
            collapse-tags-tooltip
            placeholder="全部"
            clearable
            filterable
            v-bind="customersBind"
            :filter-method="customerFilterMethod"
            @visible-change="onCustomerVisibleChange"
            class="w-full"
          >
            <el-option v-for="c in displayedCustomerOptions" :key="c.id" :label="`${c.short_name || c.name} (${c.code})`" :value="c.id" />
          </el-select>
        </el-col>
        <el-col :span="3">
          <div class="filter-label">廠商</div>
          <el-select
            v-model="filterVendorIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :filter-method="vendorFilterMethod"
            @visible-change="onVendorVisibleChange"
            placeholder="全部"
            class="w-full"
            v-bind="vendorsBind"
          >
            <el-option v-for="v in displayedVendors" :key="v.id" :label="`${v.short_name || v.name} (${v.code})`" :value="v.id" />
          </el-select>
        </el-col>
        <el-col :span="6">
          <div class="filter-label">建檔日</div>
          <div class="date-range">
            <el-input v-model="filterCreatedFrom" placeholder="起 YYYYMMDD" clearable @keyup.enter="handleSearch" />
            <span class="range-sep">~</span>
            <el-input v-model="filterCreatedTo" placeholder="迄 YYYYMMDD" clearable @keyup.enter="handleSearch" />
          </div>
        </el-col>
      </el-row>
      <el-row :gutter="16" class="filter-row">
        <el-col v-for="i in 5" :key="'cat-' + i" :span="4">
          <div class="filter-label">類別{{ i }}</div>
          <el-select v-model="filterCategoryIds[i]" placeholder="全部" clearable filterable class="w-full">
            <el-option v-for="cat in categoryLists[i]" :key="cat.id" :label="`${cat.code} - ${cat.name}`" :value="cat.id" />
          </el-select>
        </el-col>
      </el-row>
      <el-row class="filter-row btn-row">
        <el-col :span="24">
          <el-button type="primary" @click="handleSearch">搜尋</el-button>
          <el-button @click="handleReset">重設</el-button>
          <el-button type="success" :disabled="!allRows.length" @click="handleExport">匯出 Excel</el-button>
        </el-col>
      </el-row>
    </el-card>

    <!-- 檢視模式切換(明細 / 彙總)-->
    <el-tabs v-model="viewMode" class="view-mode-tabs" @tab-change="onViewModeChange">
      <el-tab-pane label="總計" name="summary" />
      <el-tab-pane label="明細" name="detail" />
    </el-tabs>

    <!-- 筆數 -->
    <div class="table-header">
      <div class="total-info">共 {{ total }} 筆</div>
    </div>
    <div
      v-if="searched"
      v-loading="loading"
      element-loading-text="搜尋中…"
      class="table-shell"
      :class="{ 'table-shell--loading': loading && !allRows.length }"
    >
      <div ref="tableWrapperRef" class="table-wrapper">
        <table v-if="rows.length" class="inv-table">
          <thead>
            <tr>
              <th class="col-model">商品型號</th>
              <th v-if="viewMode === 'detail'" class="col-customer">庫點</th>
              <th class="col-size-group">段碼</th>
              <th class="col-num">成本</th>
              <th class="col-qty">合計</th>
              <th class="col-amt">批價</th>
              <th class="col-num">建議售價</th>
              <th class="col-date">建檔日</th>
              <th v-for="ci in sizeColCount" :key="'sh-' + ci" class="col-size">{{ activeSizeOptions[ci - 1]?.label || '' }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, idx) in rows" :key="idx" :class="{ 'row-active': activeRowIndex === idx }" @click="onRowClick(row, idx)">
              <td class="col-model">{{ row.model_code }}</td>
              <td v-if="viewMode === 'detail'" class="col-customer">{{ row.customer_short_name }}</td>
              <td class="col-size-group">{{ row.size_group_code }}</td>
              <td class="col-num">{{ Math.round(Number(row.cost_start)) || '' }}</td>
              <td class="col-qty">{{ row.total_qty }}</td>
              <td class="col-amt">{{ Math.round(row.wholesale_tax_incl) }}</td>
              <td class="col-num">{{ row.msrp }}</td>
              <td class="col-date">{{ row.created_on }}</td>
              <td v-for="ci in sizeColCount" :key="'sq-' + idx + '-' + ci" class="col-size">{{ getSizeQty(row, ci - 1) || '' }}</td>
            </tr>
          </tbody>
          <tfoot v-if="rows.length">
            <tr class="row-summary">
              <td class="col-model font-bold">合計</td>
              <td v-if="viewMode === 'detail'"></td>
              <td></td>
              <td></td>
              <td class="col-qty">{{ summaryTotalQty }}</td>
              <td></td>
              <td></td>
              <!-- 批價欄留空：跨商品/跨庫點累加無實際意義 -->
              <td></td>
              <td v-for="ci in sizeColCount" :key="'sf-' + ci" class="col-size font-bold">{{ getSizeSummary(ci - 1) || '' }}</td>
            </tr>
          </tfoot>
        </table>
        <el-empty v-else-if="!loading" description="無庫存資料" />
      </div>
    </div>

    <!-- 匯出 Excel 欄位選擇 -->
    <el-dialog v-model="exportDialogVisible" title="匯出 Excel — 選擇欄位" width="360px" append-to-body>
      <div class="export-options">
        <el-checkbox v-model="exportShow.nameSpec">品名規格</el-checkbox>
        <el-checkbox v-model="exportShow.createdOn">建檔日</el-checkbox>
        <el-checkbox v-model="exportShow.cost">成本</el-checkbox>
        <el-checkbox v-model="exportShow.wholesale">批價</el-checkbox>
      </div>
      <template #footer>
        <el-button @click="exportDialogVisible = false">取消</el-button>
        <el-button type="success" @click="doExport">匯出</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-inventory {
  max-width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.export-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.filter-card {
  margin-bottom: 16px;
  flex-shrink: 0;
}
.filter-card :deep(.filter-row) {
  margin-bottom: 12px;
}
.filter-card :deep(.filter-row:last-child) {
  margin-bottom: 0;
}
.w-full {
  width: 100%;
}
.date-range {
  display: flex;
  align-items: center;
  gap: 6px;
}
.range-sep {
  color: #999;
  flex-shrink: 0;
}
.btn-row {
  text-align: right;
  padding-top: 4px;
}

/* 表格 */
/* 外層: 固定高度 + relative,放 v-loading 遮罩(不會被 scroll 帶走) */
.table-shell {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
}
.table-shell--loading {
  min-height: 200px;
}
/* 內層: 真正的 scroll 容器 */
.table-wrapper {
  flex: 1;
  min-height: 0;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  overflow: auto;
}
.inv-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  white-space: nowrap;
}
.inv-table th,
.inv-table td {
  padding: 8px 10px;
  border: 1px solid #e8e8e8;
  text-align: center;
}
.inv-table th {
  background: #fafafa;
  font-weight: 600;
  position: sticky;
  top: 0;
  z-index: 1;
  box-shadow: 0 1px 0 #e8e8e8;
}
.inv-table tbody tr {
  cursor: pointer;
}
.inv-table tbody tr:hover {
  background: #f5f7fa;
}
.row-active td {
  background: #ecf5ff !important;
}
.row-active:hover td {
  background: #d9ecff !important;
}
.inv-table tfoot {
  position: sticky;
  bottom: 0;
  z-index: 1;
}
.row-summary td {
  background: #f5f5f5;
  border-top: 2px solid #ccc;
}

.col-model {
  min-width: 90px;
  text-align: left;
}
.col-customer {
  min-width: 70px;
}
.col-size-group {
  min-width: 40px;
}
.col-num {
  min-width: 80px;
  text-align: right;
}
.col-date {
  min-width: 90px;
}
.col-size {
  min-width: 40px;
}
.col-qty {
  min-width: 60px;
  font-weight: 600;
}
.col-amt {
  min-width: 80px;
  text-align: right;
}
.font-bold {
  font-weight: 600;
}
.empty-cell {
  text-align: center;
  color: #999;
  padding: 20px;
}

/* 檢視模式切換 tab:只用 header,內容區隱藏(表格在外面渲染)*/
.view-mode-tabs {
  flex-shrink: 0;
}
.view-mode-tabs :deep(.el-tabs__header) {
  margin-bottom: 0;
}
.view-mode-tabs :deep(.el-tabs__content) {
  display: none;
}

.table-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 8px 0;
  flex-shrink: 0;
}
.total-info {
  font-size: 17px;
  color: #666;
}
</style>
