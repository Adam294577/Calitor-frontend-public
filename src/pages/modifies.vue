<script setup>
import { getModifies, getModify, createModify, updateModify, deleteModify } from '@/api/modify'
import { getProductStocksBatch } from '@/api/product'
import { today } from '@/utils/date'
import { sortItemsByModelCode } from '@/utils/modelCodeSort'
import { buildStockMap } from '@/utils/sizeStock'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useRowNavigator } from '@/hooks/useRowNavigator'
import { useAuthStore } from '@/stores/useAuthStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import SizeQtyTable from '@/components/SizeQtyTable.vue'

const authStore = useAuthStore()
const optionsStore = useOptionsStore()
const { hasPermission } = usePermissionStore()
const { customersBind, adminsBind } = useOptionsBindings()

const canEdit = computed(() => hasPermission('modify.edit'))
const canDelete = computed(() => hasPermission('modify.delete'))

// === 列表資料 ===
const items = ref([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(50)
const loading = ref(false)
const search = ref('')
const filterDateFrom = ref('')
const filterDateTo = ref(today())

// === 下拉選項 ===
const customers = computed(() => optionsStore.customers)
const admins = computed(() => optionsStore.admins)
const branchCustomers = computed(() => customers.value.filter((c) => c.branch_code))

// 庫點下拉:code 前綴優先
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(branchCustomers)

async function loadOptions() {
  await optionsStore.load()
}

// === 列表查詢 ===
async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    const params = { page: currentPage.value, page_size: pageSize.value }
    if (search.value) params.search = search.value
    if (filterDateFrom.value) params.date_from = filterDateFrom.value
    if (filterDateTo.value) params.date_to = filterDateTo.value
    const res = await getModifies(params)
    items.value = res.Data || []
    total.value = res.Total || 0
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入調整單失敗')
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
const isViewMode = ref(false)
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
  modify_date: today(),
  modify_store: '',
  fill_person_id: authStore.user?.id || null,
  remark: '',
  items: [],
})

const form = ref(emptyForm())

// === Dirty 追蹤 ===
// 編輯狀態下 form 任何欄位變更 → dirty=true → 列印按鈕變「儲存並列印」,
// 強制先 save 再列印,避免列印結果與 DB 不一致(改了未存就列印再取消)
// 忽略所有 `_` 開頭的衍生欄位,避免 SizeQtyTable batch stocks 補抓 mutate 後被當成 dirty。
function snapshotKey(f) {
  return JSON.stringify(f, (key, val) => (key.startsWith('_') ? undefined : val))
}
const initialFormSnapshot = ref('')
function snapshotForm() {
  initialFormSnapshot.value = snapshotKey(form.value)
}
const isFormDirty = computed(() => {
  if (!editingId.value || isViewMode.value) return false
  if (!initialFormSnapshot.value) return false
  return snapshotKey(form.value) !== initialFormSnapshot.value
})

const rules = {
  modify_date: [{ required: true, message: '請選擇日期', trigger: 'blur' }],
  modify_store: [{ required: true, message: '請選擇調整庫點', trigger: 'change' }],
}

// 由 modify_store(branch_code) 反查 customer_id
const modifyCustomerId = computed(() => {
  if (!form.value.modify_store) return null
  const c = branchCustomers.value.find((c) => c.branch_code === form.value.modify_store)
  return c?.id || null
})

async function openCreate() {
  if (dialogLoading.value) return
  dialogTitle.value = '新增調整單'
  isViewMode.value = false
  editingId.value = null
  form.value = emptyForm()
  showDialog.value = true
  dialogLoading.value = true
  try {
    await loadOptions()
    const branch01 = branchCustomers.value.find((c) => c.code === '01')
    if (branch01) form.value.modify_store = branch01.branch_code
  } finally {
    dialogLoading.value = false
  }
}

async function openEdit(row) {
  if (dialogLoading.value) return
  const editable = canEdit.value
  dialogTitle.value = editable ? '修改調整單' : '檢視調整單'
  isViewMode.value = !editable
  editingId.value = row.id
  form.value = emptyForm()
  showDialog.value = true
  dialogLoading.value = true
  try {
    const [, res] = await Promise.all([loadOptions(), getModify(row.id)])
    const d = res.Data

    // size_stocks 改由 stocks-batch 獨立批次取（先前 GetModify 內嵌 preload 在大筆數時 timeout）
    const productIds = [...new Set((d.items || []).map((it) => it.product_id).filter(Boolean))]
    let stocksByProduct = {}
    if (productIds.length && d.customer_id) {
      try {
        const sres = await getProductStocksBatch({ product_ids: productIds, customer_id: d.customer_id })
        stocksByProduct = sres.Data?.stocks || {}
      } catch {
        stocksByProduct = {}
      }
    }

    form.value = {
      modify_no: d.modify_no,
      modify_date: d.modify_date,
      modify_store: d.modify_store,
      fill_person_id: d.fill_person_id,
      remark: d.remark || '',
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

        const { map: stockMap, total: stockTotal } = buildStockMap(stocksByProduct[item.product_id] || [])

        return {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          item_order: item.item_order,
          sizes: options.map((o) => ({ size_option_id: o.id, qty: sizeQty[o.id] || 0 })),
          _sizeOptions: options,
          _sizeGroups: groups,
          _product: item.product,
          _sizeQty: sizeQty,
          _stockMap: stockMap,
          _stockTotal: stockTotal,
        }
      }),
    }
    // 舊資料的 item_order 可能不是自然序,開啟視窗時也排一次,
    // 讓畫面立刻顯示與報表/列印一致的順序。
    form.value.items = sortItemsByModelCode(form.value.items)
  } catch (err) {
    ElMessage.error('載入調整單失敗')
    showDialog.value = false
  } finally {
    dialogLoading.value = false
  }
  await nextTick()
  snapshotForm()
}

function onDialogOpen() {
  nextTick(() => formRef.value?.clearValidate())
}

const submitting = ref(false)

async function submitForm({ printAfter = false } = {}) {
  if (submitting.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }

  const validItems = form.value.items.filter((i) => i.product_id)
  if (!validItems.length) {
    ElMessage.warning('請至少新增一筆商品明細')
    return
  }

  const zeroQtyRows = validItems.filter((i) => !i._sizeQty || Object.values(i._sizeQty).every((q) => !q))
  if (zeroQtyRows.length) {
    try {
      await ElMessageBox.confirm(`${zeroQtyRows.length} 列數量為 0，確定要儲存嗎？`, '提示', { type: 'warning' })
    } catch {
      return
    }
  }

  // 依 model_code 自然序重排(對齊後端覆寫邏輯),
  // 「儲存後不關閉」時畫面立刻顯示與 DB 一致的順序。
  form.value.items = sortItemsByModelCode(form.value.items)
  const sortedValidItems = form.value.items.filter((i) => i.product_id)

  const payload = {
    modify_date: form.value.modify_date,
    modify_store: form.value.modify_store,
    fill_person_id: form.value.fill_person_id,
    remark: form.value.remark,
    items: sortedValidItems.map((item, idx) => ({
      product_id: item.product_id,
      size_group_id: item.size_group_id,
      item_order: idx,
      sizes: (item.sizes || []).filter((s) => s.qty !== 0),
    })),
  }

  submitting.value = true
  try {
    const wasEditing = !!editingId.value
    if (editingId.value) {
      await updateModify(editingId.value, payload)
      ElMessage.success('更新成功')
    } else {
      await createModify(payload)
      ElMessage.success('新增成功')
    }
    if (printAfter && editingId.value) {
      // 儲存並列印:重新載入該筆,確保列印用 DB 最新資料
      const id = editingId.value
      await fetchData()
      const row = items.value.find((i) => i.id === id) || { id }
      await openEdit(row)
      await nextTick()
      handlePrint()
    } else {
      if (!(wasEditing && keepOpenAfterSave.value)) {
        showDialog.value = false
      }
      fetchData()
    }
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  } finally {
    submitting.value = false
  }
}

async function handleDelete(row) {
  try {
    await ElMessageBox.confirm(`確定要刪除調整單「${row.modify_no}」嗎？`, '確認刪除', { type: 'warning' })
  } catch {
    return
  }
  try {
    await deleteModify(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '刪除失敗')
  }
}

// 庫點名稱
function storeName(branchCode) {
  const c = branchCustomers.value.find((c) => c.branch_code === branchCode)
  return c ? `${c.code} ${c.name}` : branchCode
}

// === 列印 ===
const PRINT_SIZE_COLS = 17
// 基準(1 個尺碼群組)時 A4 一頁可容納的 body 行數。
// 每多 1 個尺碼群組,thead 多 1 行,body 容量等量減少,否則瀏覽器會強制中斷整頁。
const PRINT_ROWS_NORMAL_BASE = 24
const PRINT_ROWS_LAST_BASE = 22

function paginationLimits() {
  const extra = Math.max(0, printSizeGroups.value.length - 1)
  return {
    normal: Math.max(8, PRINT_ROWS_NORMAL_BASE - extra),
    last: Math.max(6, PRINT_ROWS_LAST_BASE - extra),
  }
}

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

const printItems = computed(() => {
  return form.value.items
    .filter((i) => i.product_id)
    .map((item) => {
      const sg = (item._sizeGroups || []).find((g) => g.id === item.size_group_id)
      const options = item._sizeOptions || []
      const sizeQties = new Array(PRINT_SIZE_COLS).fill(0)
      options.forEach((opt, i) => {
        if (i < PRINT_SIZE_COLS) sizeQties[i] = item._sizeQty?.[opt.id] || 0
      })
      const totalQty = sizeQties.reduce((s, q) => s + q, 0)
      const cat5Map = (item._product?.category_maps || []).find((m) => m.category_type === 5)
      const colorName = cat5Map?.category5?.name || ''
      return {
        modelCode: item._product?.model_code || '',
        colorName,
        sizeGroupCode: sg?.code || '',
        sizeQties,
        qty: totalQty,
      }
    })
})

const printTotalQty = computed(() => printItems.value.reduce((s, i) => s + i.qty, 0))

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
  // 動態決定尺碼欄數,避免列印渲染多餘空格佔用版面寬度
  const maxLabels = sizeGroups.length ? Math.max(...sizeGroups.map((g) => g.labels.length)) : 0
  const cols = Math.min(PRINT_SIZE_COLS, Math.max(1, maxLabels))

  const { normal: rowsNormal, last: rowsLast } = paginationLimits()
  const pages = []
  let offset = 0
  while (offset < allItems.length) {
    const remaining = allItems.length - offset
    if (remaining <= rowsLast) {
      pages.push(allItems.slice(offset))
      offset = allItems.length
    } else {
      pages.push(allItems.slice(offset, offset + rowsNormal))
      offset += rowsNormal
    }
  }
  if (!pages.length) pages.push([])
  const totalPages = pages.length

  const storeLabel = storeName(form.value.modify_store) || ''
  const adminUser = admins.value.find((a) => a.id === form.value.fill_person_id)
  const fillPerson = adminUser ? `${adminUser.account || ''} ${adminUser.name || ''}`.trim() : ''

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  }

  function headerHtml(pageNum) {
    return `
      <div class="title">
        <div class="company">佳立特有限公司</div>
        <div class="doc-type">調整單</div>
      </div>
      <div class="header-grid">
        <div>調整單號: <b>${escapeHtml(form.value.modify_no || '')}</b></div>
        <div>調整日期: <b>${escapeHtml(form.value.modify_date || '')}</b></div>
        <div>調整庫點: <b>${escapeHtml(storeLabel)}</b></div>
        <div>填單業務助理: <b>${escapeHtml(fillPerson)}</b></div>
        <div class="header-row-full">
          <span></span>
          <span><b>第 ${pageNum} 頁</b></span>
        </div>
      </div>`
  }

  function theadHtml() {
    let html = '<thead>'
    for (const sg of sizeGroups) {
      html += '<tr>'
      html += '<td class="c-no"></td>'
      html += '<td class="c-model"></td>'
      html += '<td class="c-color"></td>'
      html += `<td class="c-code">${escapeHtml(sg.code)}</td>`
      for (let i = 0; i < cols; i++) {
        html += `<td class="c-sz">${escapeHtml(sg.labels[i] || '')}</td>`
      }
      html += '<td class="c-num"></td>'
      html += '</tr>'
    }
    html += '<tr class="col-header">'
    html += '<th class="c-no">編號</th>'
    html += '<th class="c-model">型號</th>'
    html += '<th class="c-color">顏色</th>'
    html += '<th class="c-code">碼</th>'
    for (let i = 0; i < cols; i++) html += '<th class="c-sz"></th>'
    html += '<th class="c-num">數量</th>'
    html += '</tr>'
    html += '</thead>'
    return html
  }

  function itemRowHtml(item, idx) {
    let html = '<tr>'
    html += `<td class="c-no">${String(idx + 1).padStart(3, '0')}</td>`
    html += `<td class="c-model">${escapeHtml(item.modelCode)}</td>`
    html += `<td class="c-color">${escapeHtml(item.colorName)}</td>`
    html += `<td class="c-code">${escapeHtml(item.sizeGroupCode)}</td>`
    for (let i = 0; i < cols; i++) {
      html += `<td class="c-sz">${item.sizeQties[i] || ''}</td>`
    }
    html += `<td class="c-num">${item.qty || ''}</td>`
    html += '</tr>'
    return html
  }

  let pagesHtml = ''
  let runningIdx = 0
  for (let p = 0; p < totalPages; p++) {
    const pageItems = pages[p]
    const isLastPage = p === totalPages - 1
    pagesHtml += '<div class="page">'
    pagesHtml += headerHtml(p + 1)
    pagesHtml += `<div class="data-table-wrap"><table class="data-table">${theadHtml()}<tbody>`
    for (const item of pageItems) {
      pagesHtml += itemRowHtml(item, runningIdx)
      runningIdx++
    }
    pagesHtml += '</tbody></table></div>'
    if (isLastPage) {
      pagesHtml += `<div class="summary-line">
        <span>合計數量: <b>${printTotalQty.value}</b></span>
      </div>`
    }
    pagesHtml += '</div>'
  }

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body { font-family: "Microsoft JhengHei", "微軟正黑體", sans-serif; margin: 0; padding: 0; color: #333; font-size: 16px; }

    .page { page-break-after: always; break-after: page; padding: 10mm 14mm 10mm 8mm; }
    .page:last-child { page-break-after: avoid; break-after: avoid; }

    /* 標題 */
    .title { text-align: center; margin-bottom: 10px; }
    .company { font-size: 25px; font-weight: 700; letter-spacing: 4px; }
    .doc-type { font-size: 20px; font-weight: 600; margin-top: 4px; }

    /* 表頭資訊 */
    .header-grid {
      display: grid; grid-template-columns: 1fr 1fr;
      font-size: 16px; padding-bottom: 12px; margin-bottom: 16px;
      border-bottom: 1px solid #333;
      column-gap: 16px;
    }
    .header-grid > div { padding: 4px 2px; word-break: break-all; }
    .header-grid > .header-row-full {
      grid-column: 1 / -1;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 16px;
      word-break: keep-all;
    }

    /* 資料表格 */
    .data-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      border: 1px solid #555;
      font-size: 15px;
    }
    .data-table th, .data-table td {
      border: 1px solid #555;
      padding: 6px 3px;
      text-align: center !important;
      line-height: 1.3;
      overflow: hidden;
    }
    .data-table th { background: #eee; font-weight: 600; white-space: nowrap; }
    .data-table thead { display: table-header-group; }

    .data-table .c-no { width: 30px; }
    .data-table .c-model { width: 72px; }
    .data-table .c-color { width: 32px; font-size: 13px; }
    .data-table .c-code { width: 18px; }
    .data-table .c-sz { width: 18px; font-size: 13px; }
    .data-table .c-num { width: 38px; }

    /* 合計 */
    .summary-line {
      display: flex; justify-content: flex-end; gap: 40px;
      font-size: 18px; font-weight: 600; padding: 6px 0;
      border-top: 1px solid #333; margin-top: -1px;
    }
  </style></head><body>${pagesHtml}</body></html>`
}
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">庫存調整作業</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增調整單
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap gap-3">
        <el-input v-model="search" placeholder="搜尋調整單號..." clearable :disabled="loading" style="width: 240px" @keydown.enter.prevent="doSearch">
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
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>

      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="modify_no" label="調整單號" width="200" sortable />
        <el-table-column label="調整日期" width="120" sortable prop="modify_date">
          <template #default="{ row }">{{ row.modify_date }}</template>
        </el-table-column>
        <el-table-column label="調整庫點" width="200">
          <template #default="{ row }">{{ storeName(row.modify_store) }}</template>
        </el-table-column>
        <el-table-column label="填單業務助理" width="160">
          <template #default="{ row }">{{ row.fill_person ? `${row.fill_person.account} ${row.fill_person.name}` : '' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="180">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">{{ canEdit ? '修改' : '檢視' }}</el-button>
            <el-button v-if="canDelete" class="btn-danger" @click="handleDelete(row)">刪除</el-button>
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

    <!-- 新增/編輯/檢視 Dialog -->
    <el-dialog
      v-model="showDialog"
      :title="dialogTitle"
      top="1vh"
      :close-on-click-modal="false"
      class="crud-dialog modify-dialog"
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
        label-width="140px"
        size="large"
        :disabled="isViewMode"
      >
        <div class="form-grid-3">
          <el-form-item label="調整單號">
            <span v-if="editingId" class="font-600">{{ form.modify_no }}</span>
            <span v-else style="color: #999">（儲存後自動產生）</span>
          </el-form-item>
          <el-form-item label="調整日期" prop="modify_date">
            <el-input v-model="form.modify_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="調整庫點" prop="modify_store">
            <el-select
              v-model="form.modify_store"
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
        </div>
        <div class="form-grid-3">
          <el-form-item label="填單業務助理">
            <el-select v-model="form.fill_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="備註" class="col-span-2">
            <el-input v-model="form.remark" type="textarea" :rows="1" />
          </el-form-item>
        </div>

        <!-- 調整明細 -->
        <div class="section-title">調整明細</div>
        <SizeQtyTable v-model="form.items" type="modify" :customer-id="modifyCustomerId" :readonly="isViewMode" />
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
            <el-button @click="showDialog = false">{{ isViewMode ? '關閉' : '取消' }}</el-button>
            <el-button v-if="!isViewMode" type="primary" :loading="submitting" @click="submitForm()">確認</el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style>
.modify-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
}
</style>
