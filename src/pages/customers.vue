<script setup>
import { getCustomers, createCustomer, updateCustomer, deleteCustomer } from '@/api/customer'
import { getLocations } from '@/api/masterData'
import { today } from '@/utils/date'
import { useCrudTable } from '@/hooks/useCrudTable'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { usePermissionStore } from '@/stores/usePermissionStore'

const optionsStore = useOptionsStore()
const { hasPermission } = usePermissionStore()
const { adminsBind } = useOptionsBindings()
const salesmen = computed(() => (optionsStore.admins || []).filter((a) => /^M\d+$/.test(a.account)))

const locations = ref([])
const filterLocation = ref(null)
const filterVisible = ref(null)

const emptyForm = () => ({
  code: '',
  branch_code: '',
  chain_no: '',
  name: '',
  short_name: '',
  category: '',
  salesman_id: null,
  month: '',
  closing_date: 26,
  tax_id: '',
  invoice_name: '',
  tax_rate: 5,
  tax_mode: 2,
  discount: 100,
  created_date: today(),
  credit_limit: 0,
  is_visible: true,
  is_credit_restricted: true,
  owner: '',
  contact_person: '',
  phone1: '',
  phone2: '',
  fax: '',
  email: '',
  invoice_address: '',
  billing_address: '',
  shipping_address: '',
  location_id: null,
  district: '',
  note: '',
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
  api: { list: getCustomers, create: createCustomer, update: updateCustomer, delete: deleteCustomer },
  label: '客戶',
  emptyForm,
  mapEditRow: (row) => {
    const f = emptyForm()
    for (const key of Object.keys(f)) f[key] = row[key] ?? f[key]
    return f
  },
  buildParams: () => {
    const p = {}
    if (filterLocation.value) p.location_id = filterLocation.value
    if (filterVisible.value !== null) p.is_visible = filterVisible.value
    return p
  },
  manualSearch: true,
  onReset: () => {
    filterLocation.value = null
    filterVisible.value = null
  },
  afterSubmit: () => optionsStore.invalidate(),
  afterDelete: () => optionsStore.invalidate(),
})

useDialogBodyLock(showDialog)

async function toggleVisible(row) {
  const action = row.is_visible ? '隱藏' : '顯示'
  await ElMessageBox.confirm(`確定要將客戶「${row.name}」切換為「${action}」嗎？`, '確認', { type: 'warning' })
  try {
    await updateCustomer(row.id, { is_visible: !row.is_visible })
    ElMessage.success(`已切換為${action}`)
    fetchData()
    optionsStore.invalidate()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

const rules = {
  code: [{ required: true, message: '請輸入客戶代號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入客戶名稱', trigger: 'blur' }],
}

onMounted(async () => {
  try {
    await optionsStore.load()
    const res = await getLocations({ page_size: 9999 })
    locations.value = res.Data
  } catch (err) {
    ElMessage.error('載入地區資料失敗')
    console.error('customers onMounted error', err)
  }
})
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">客戶管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增客戶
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
        <el-select v-model="filterLocation" placeholder="地理位置" clearable :disabled="loading" style="width: 180px">
          <el-option v-for="loc in locations" :key="loc.id" :label="loc.name" :value="loc.id" />
        </el-select>
        <el-select v-model="filterVisible" placeholder="顯示狀態" clearable :disabled="loading" style="width: 140px">
          <el-option label="顯示" :value="true" />
          <el-option label="隱藏" :value="false" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>
      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="code" label="代號" width="120" sortable />
        <el-table-column prop="name" label="名稱" min-width="160" sortable />
        <el-table-column prop="short_name" label="簡稱" width="120" />
        <el-table-column prop="owner" label="負責人" width="100" />
        <el-table-column prop="phone1" label="電話" width="140" />
        <el-table-column label="顯示" width="80">
          <template #default="{ row }">
            <el-tag :type="row.is_visible ? 'success' : 'info'" size="small">{{ row.is_visible ? '顯示' : '隱藏' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="280">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-button class="btn-warning" @click="toggleVisible(row)">
              {{ row.is_visible ? '隱藏' : '顯示' }}
            </el-button>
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

    <el-dialog v-model="showDialog" :title="dialogTitle" width="780px" top="5vh" :close-on-click-modal="false" class="crud-dialog">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="138px" size="large">
        <div class="section-title">基本資訊</div>
        <div class="form-grid">
          <el-form-item label="客戶代號" prop="code"
            ><el-input v-model="form.code" :maxlength="6" :disabled="!!editingId && !hasPermission('edit-master-code')"
          /></el-form-item>
          <el-form-item label="分店代號"><el-input v-model="form.branch_code" /></el-form-item>
          <el-form-item label="連鎖號"><el-input v-model="form.chain_no" /></el-form-item>
          <el-form-item label="建檔日"
            ><span>{{ form.created_date }}</span></el-form-item
          >
        </div>
        <el-form-item label="客戶名稱" prop="name"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="客戶簡稱"><el-input v-model="form.short_name" /></el-form-item>
        <div class="form-grid">
          <el-form-item label="類別"><el-input v-model="form.category" /></el-form-item>
          <el-form-item label="月份"><el-input v-model="form.month" /></el-form-item>
        </div>
        <el-form-item label="負責業務">
          <el-select v-model="form.salesman_id" placeholder="請選擇" clearable v-bind="adminsBind">
            <el-option v-for="a in salesmen" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
          </el-select>
        </el-form-item>
        <div class="form-grid">
          <el-form-item label="結帳日期"><el-input-number v-model="form.closing_date" :min="1" :max="31" /></el-form-item>
          <el-form-item label="統一編號"><el-input v-model="form.tax_id" /></el-form-item>
        </div>
        <el-form-item label="發票名稱"><el-input v-model="form.invoice_name" /></el-form-item>

        <div class="section-title">帳務</div>
        <div class="form-grid">
          <el-form-item label="稅率"><el-input-number v-model="form.tax_rate" :min="0" /></el-form-item>
          <el-form-item label="折扣"><el-input-number v-model="form.discount" :min="1" :max="100" /></el-form-item>
        </div>
        <div class="form-grid">
          <el-form-item label="出貨稅金">
            <el-radio-group v-model="form.tax_mode">
              <el-radio :value="2">應稅</el-radio>
              <el-radio :value="1">含稅</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="顯示狀態">
            <el-radio-group v-model="form.is_visible">
              <el-radio :value="true">顯示</el-radio>
              <el-radio :value="false">不顯示</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>
        <div class="section-title">聯絡資訊</div>
        <div class="form-grid">
          <el-form-item label="負責人"><el-input v-model="form.owner" /></el-form-item>
          <el-form-item label="聯絡人"><el-input v-model="form.contact_person" /></el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="電話一"><el-input v-model="form.phone1" /></el-form-item>
          <el-form-item label="電話二"><el-input v-model="form.phone2" /></el-form-item>
          <el-form-item label="傳真"><el-input v-model="form.fax" /></el-form-item>
        </div>
        <el-form-item label="E-Mail"><el-input v-model="form.email" /></el-form-item>

        <div class="section-title">地址</div>
        <el-form-item label="發票地址"><el-input v-model="form.invoice_address" /></el-form-item>
        <el-form-item label="對帳地址"><el-input v-model="form.billing_address" /></el-form-item>
        <el-form-item label="送貨地址"><el-input v-model="form.shipping_address" /></el-form-item>
        <div class="form-grid">
          <el-form-item label="地理位置">
            <el-select v-model="form.location_id" placeholder="請選擇" clearable>
              <el-option v-for="loc in locations" :key="loc.id" :label="loc.name" :value="loc.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="地區"><el-input v-model="form.district" /></el-form-item>
        </div>

        <div class="section-title">其他</div>
        <el-form-item label="備註"><el-input v-model="form.note" type="textarea" :rows="3" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>
