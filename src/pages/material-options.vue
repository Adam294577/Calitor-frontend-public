<script setup>
import { getMaterialOptions, createMaterialOption, updateMaterialOption, deleteMaterialOption } from '@/api/masterData'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'

const currentKind = ref('material_outer')
const kindNames = {
  material_outer: '鞋面',
  material_inner: '材質(內)',
  toe_cap_trim: '包頭包邊',
  lining: '內裡',
  sock: '鞋墊',
  sole: '大底',
}
const items = ref([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(100)
const loading = ref(false)
const showDialog = ref(false)
const dialogTitle = ref('')
const editingId = ref(null)
const formRef = ref(null)
const searchText = ref('')
const form = ref({ name: '', is_active: true })

async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    const params = { page: currentPage.value, page_size: pageSize.value, kind: currentKind.value }
    if (searchText.value) params.search = searchText.value
    const res = await getMaterialOptions(params)
    items.value = res.Data
    total.value = res.Total || 0
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入材質選項失敗')
  } finally {
    loading.value = false
  }
}

watch(currentKind, () => {
  searchText.value = ''
  currentPage.value = 1
  items.value = []
  total.value = 0
})

function doSearch() {
  currentPage.value = 1
  fetchData()
}
function resetSearch() {
  searchText.value = ''
  currentPage.value = 1
  fetchData()
}

function openCreate() {
  dialogTitle.value = `新增${kindNames[currentKind.value]}`
  editingId.value = null
  form.value = { name: '', is_active: true }
  showDialog.value = true
}
function openEdit(row) {
  dialogTitle.value = `修改${kindNames[currentKind.value]}`
  editingId.value = row.id
  form.value = { name: row.name, is_active: row.is_active }
  showDialog.value = true
}
async function submitForm() {
  try {
    await formRef.value.validate()
  } catch {
    return
  }
  try {
    if (editingId.value) {
      await updateMaterialOption(editingId.value, form.value)
      ElMessage.success('更新成功')
    } else {
      await createMaterialOption({ ...form.value, kind: currentKind.value })
      ElMessage.success('新增成功')
    }
    showDialog.value = false
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}
async function handleDelete(row) {
  await ElMessageBox.confirm(`確定要刪除「${row.name}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteMaterialOption(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

const rules = {
  name: [{ required: true, message: '請輸入名稱', trigger: 'blur' }],
}

useDialogBodyLock(showDialog)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">材質選項管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增{{ kindNames[currentKind] }}
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <el-radio-group v-model="currentKind">
          <el-radio-button v-for="(label, key) in kindNames" :key="key" :value="key">{{ label }}</el-radio-button>
        </el-radio-group>
        <el-input v-model="searchText" placeholder="搜尋名稱..." clearable :disabled="loading" style="width: 260px" @keydown.enter.prevent="doSearch">
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>
      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="name" label="名稱" sortable />
        <el-table-column label="狀態" width="100">
          <template #default="{ row }">
            <el-tag :type="row.is_active ? 'success' : 'info'" size="small">{{ row.is_active ? '啟用' : '停用' }}</el-tag>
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
          @current-change="
            (p) => {
              currentPage = p
              fetchData()
            }
          "
          @size-change="
            (s) => {
              pageSize = s
              currentPage = 1
              fetchData()
            }
          "
        />
      </div>
    </el-card>

    <el-dialog v-model="showDialog" :title="dialogTitle" width="480px" class="crud-dialog" :close-on-click-modal="false">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="110px" size="large">
        <el-form-item label="名稱" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="狀態">
          <el-switch v-model="form.is_active" active-text="啟用" inactive-text="停用" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>
