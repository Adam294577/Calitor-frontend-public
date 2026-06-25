<script setup>
import { getProductCategories, createProductCategory, updateProductCategory, deleteProductCategory } from '@/api/masterData'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { usePermissionStore } from '@/stores/usePermissionStore'

const { hasPermission } = usePermissionStore()

const currentLevel = ref(1)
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
const form = ref({ code: '', name: '' })

const levelNames = { 1: '類別1', 2: '類別2', 3: '類別3', 4: '類別4', 5: '類別5' }

const cache = new Map()

function getCacheKey() {
  return `${currentLevel.value}|${currentPage.value}|${pageSize.value}|${searchText.value}`
}

function clearLevelCache(level) {
  for (const key of cache.keys()) {
    if (key.startsWith(`${level}|`)) cache.delete(key)
  }
}

async function fetchData() {
  const cacheKey = getCacheKey()
  const cached = cache.get(cacheKey)
  if (cached) {
    items.value = cached.Data
    total.value = cached.Total || 0
    return
  }
  if (loading.value) return
  loading.value = true
  try {
    const params = { page: currentPage.value, page_size: pageSize.value }
    if (searchText.value) params.search = searchText.value
    const res = await getProductCategories(currentLevel.value, params)
    items.value = res.Data
    total.value = res.Total || 0
    cache.set(cacheKey, res)
  } catch (err) {
    items.value = []
    ElMessage.error(err.response?.data?.Message || '載入商品類別失敗')
  } finally {
    loading.value = false
  }
}

watch(currentLevel, () => {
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
  dialogTitle.value = `新增${levelNames[currentLevel.value]}`
  editingId.value = null
  form.value = { code: '', name: '' }
  showDialog.value = true
}
function openEdit(row) {
  dialogTitle.value = `修改${levelNames[currentLevel.value]}`
  editingId.value = row.id
  form.value = { code: row.code, name: row.name }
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
      await updateProductCategory(currentLevel.value, editingId.value, form.value)
      ElMessage.success('更新成功')
    } else {
      await createProductCategory(currentLevel.value, form.value)
      ElMessage.success('新增成功')
    }
    showDialog.value = false
    clearLevelCache(currentLevel.value)
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}
async function handleDelete(row) {
  await ElMessageBox.confirm(`確定要刪除「${row.name}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteProductCategory(currentLevel.value, row.id)
    ElMessage.success('刪除成功')
    clearLevelCache(currentLevel.value)
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

const rules = {
  code: [{ required: true, message: '請輸入代號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入名稱', trigger: 'blur' }],
}

useDialogBodyLock(showDialog)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">商品類別管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增{{ levelNames[currentLevel] }}
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <el-radio-group v-model="currentLevel">
          <el-radio-button v-for="l in 5" :key="l" :value="l">{{ levelNames[l] }}</el-radio-button>
        </el-radio-group>
        <el-input
          v-model="searchText"
          placeholder="搜尋代號或名稱..."
          clearable
          :disabled="loading"
          style="width: 260px"
          @keydown.enter.prevent="doSearch"
        >
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>
      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="code" label="代號" width="200" sortable />
        <el-table-column prop="name" label="名稱" sortable />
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
        <el-form-item label="代號" prop="code">
          <el-input v-model="form.code" :disabled="!!editingId && !hasPermission('edit-master-code')" />
        </el-form-item>
        <el-form-item label="名稱" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>
