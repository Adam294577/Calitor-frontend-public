<script setup>
import { getVendors, createVendor, updateVendor, deleteVendor } from '@/api/vendor'
import { getVendorCategories } from '@/api/masterData'
import { today } from '@/utils/date'
import { useCrudTable } from '@/hooks/useCrudTable'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { usePermissionStore } from '@/stores/usePermissionStore'

const optionsStore = useOptionsStore()
const { hasPermission } = usePermissionStore()

const categories = ref([])
const filterCategory = ref(null)
const categoriesLoaded = ref(false)

const emptyForm = () => ({
  code: '',
  tax_id: '',
  created_date: today(),
  name: '',
  short_name: '',
  category_id: null,
  closing_date: 26,
  is_visible: true,
  owner: '',
  contact_person: '',
  phone1: '',
  phone2: '',
  fax: '',
  invoice_address: '',
  company_address: '',
  email: '',
  discount: 100,
  note: '',
  payment_term: 0,
  tax_rate: 5,
  prior_payable: 0,
  prepaid_amount: 0,
})

const {
  items,
  total,
  currentPage,
  pageSize,
  loading,
  showDialog,
  dialogTitle,
  formRef,
  search,
  form,
  fetchData,
  doSearch,
  resetSearch,
  handlePageChange,
  handleSizeChange,
  openCreate,
  openEdit,
  submitForm,
  handleDelete,
  editingId,
} = useCrudTable({
  api: { list: getVendors, create: createVendor, update: updateVendor, delete: deleteVendor },
  label: '廠商',
  emptyForm,
  mapEditRow: (row) => {
    const f = emptyForm()
    for (const key of Object.keys(f)) f[key] = row[key] ?? f[key]
    return f
  },
  buildParams: () => {
    const p = {}
    if (filterCategory.value) p.category_id = filterCategory.value
    return p
  },
  manualSearch: true,
  onReset: () => {
    filterCategory.value = null
  },
  afterSubmit: () => optionsStore.invalidate(),
  afterDelete: () => optionsStore.invalidate(),
})

useDialogBodyLock(showDialog)

const rules = {
  code: [{ required: true, message: '請輸入廠商代號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入廠商名稱', trigger: 'blur' }],
}

// 從廠商列表資料提取類別選項，無需額外權限
watch(
  items,
  (list) => {
    if (categoriesLoaded.value || !list?.length) return
    const map = new Map()
    for (const v of list) {
      if (v.category?.id && !map.has(v.category.id)) {
        map.set(v.category.id, { id: v.category.id, name: v.category.name })
      }
    }
    if (map.size) {
      categories.value = [...map.values()].sort((a, b) => a.id - b.id)
      categoriesLoaded.value = true
    }
  },
  { immediate: true },
)

// dialog 需要完整類別列表（含沒有廠商使用的類別），懶載入
async function loadCategories() {
  if (categoriesLoaded.value) return
  try {
    const res = await getVendorCategories({ page_size: 9999 })
    categories.value = res.Data
    categoriesLoaded.value = true
  } catch {
    /* 已從廠商資料提取，忽略 */
  }
}

watch(showDialog, (val) => {
  if (val) loadCategories()
})
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">廠商管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增廠商
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex gap-3">
        <el-input
          v-model="search"
          placeholder="搜尋代號、名稱..."
          clearable
          :disabled="loading"
          style="width: 300px"
          @keydown.enter.prevent="doSearch"
        >
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-select v-model="filterCategory" placeholder="類別" clearable :disabled="loading" style="width: 180px">
          <el-option v-for="cat in categories" :key="cat.id" :label="cat.name" :value="cat.id" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>
      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="code" label="代號" width="120" sortable />
        <el-table-column prop="name" label="名稱" min-width="160" sortable />
        <el-table-column prop="short_name" label="簡稱" width="120" />
        <el-table-column label="類別" width="120">
          <template #default="{ row }">{{ row.category?.name || '-' }}</template>
        </el-table-column>
        <el-table-column prop="owner" label="負責人" width="100" />
        <el-table-column prop="phone1" label="電話" width="140" />
        <el-table-column label="顯示" width="80">
          <template #default="{ row }">
            <el-tag :type="row.is_visible ? 'success' : 'info'" size="small">{{ row.is_visible ? '顯示' : '隱藏' }}</el-tag>
          </template>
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

    <el-dialog v-model="showDialog" :title="dialogTitle" width="900px" top="5vh" :close-on-click-modal="false" class="crud-dialog">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="125px" size="large">
        <div class="section-title">基本資訊</div>
        <div class="form-grid-3">
          <el-form-item label="廠商代號" prop="code"
            ><el-input v-model="form.code" :maxlength="6" :disabled="!!editingId && !hasPermission('edit-master-code')"
          /></el-form-item>
          <el-form-item label="統一編號"><el-input v-model="form.tax_id" /></el-form-item>
          <el-form-item label="建檔日"
            ><span>{{ form.created_date }}</span></el-form-item
          >
        </div>
        <el-form-item label="廠商名稱" prop="name"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="簡稱"><el-input v-model="form.short_name" /></el-form-item>
        <div class="form-grid-3">
          <el-form-item label="類別">
            <el-select v-model="form.category_id" placeholder="請選擇" clearable>
              <el-option v-for="cat in categories" :key="cat.id" :label="cat.name" :value="cat.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="結帳日期"><el-input-number v-model="form.closing_date" :min="1" :max="31" /></el-form-item>
          <el-form-item label="顯示狀態">
            <el-radio-group v-model="form.is_visible">
              <el-radio :value="true">顯示</el-radio>
              <el-radio :value="false">不顯示</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>

        <div class="section-title">聯絡資訊</div>
        <el-form-item label="負責人"><el-input v-model="form.owner" /></el-form-item>
        <el-form-item label="聯絡人"><el-input v-model="form.contact_person" /></el-form-item>
        <div class="form-grid-3">
          <el-form-item label="電話一"><el-input v-model="form.phone1" /></el-form-item>
          <el-form-item label="電話二"><el-input v-model="form.phone2" /></el-form-item>
          <el-form-item label="傳真"><el-input v-model="form.fax" /></el-form-item>
        </div>
        <el-form-item label="發票地址"><el-input v-model="form.invoice_address" /></el-form-item>
        <el-form-item label="公司地址"><el-input v-model="form.company_address" /></el-form-item>
        <div class="form-grid">
          <el-form-item label="E-Mail"><el-input v-model="form.email" /></el-form-item>
          <el-form-item label="折扣"><el-input-number v-model="form.discount" :min="1" :max="100" /></el-form-item>
        </div>

        <div class="section-title">帳務</div>
        <div class="form-grid">
          <el-form-item label="備註"><el-input v-model="form.note" type="textarea" :rows="2" /></el-form-item>
          <el-form-item label="票期"><el-input-number v-model="form.payment_term" :min="0" /></el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="稅率"><el-input-number v-model="form.tax_rate" :min="0" /></el-form-item>
          <el-form-item label="前期應付"><el-input-number v-model="form.prior_payable" /></el-form-item>
          <el-form-item label="預付貨款"><el-input-number v-model="form.prepaid_amount" /></el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>
