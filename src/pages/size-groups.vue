<script setup>
import {
  getSizeGroups,
  createSizeGroup,
  updateSizeGroup,
  deleteSizeGroup,
  createSizeOption,
  updateSizeOption,
  deleteSizeOption,
} from '@/api/masterData'
import { useCrudTable } from '@/hooks/useCrudTable'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { usePermissionStore } from '@/stores/usePermissionStore'

const { hasPermission } = usePermissionStore()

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
  api: { list: getSizeGroups, create: createSizeGroup, update: updateSizeGroup, delete: deleteSizeGroup },
  label: '尺碼組',
  emptyForm: () => ({ code: '', name: '' }),
  mapEditRow: (row) => ({ code: row.code, name: row.name }),
  manualSearch: true,
})

const rules = {
  code: [{ required: true, message: '請輸入代號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入名稱', trigger: 'blur' }],
}

// 展開行的 SizeOption 管理
const expandedRows = ref([])
const optionDialog = ref(false)
const optionForm = ref({ code: '', label: '', sort_order: 0 })
const editingOptionId = ref(null)
const currentGroupId = ref(null)
const optionFormRef = ref(null)

function openAddOption(groupId) {
  currentGroupId.value = groupId
  editingOptionId.value = null
  optionForm.value = { code: '', label: '', sort_order: 0 }
  optionDialog.value = true
}
function openEditOption(option, groupId) {
  currentGroupId.value = groupId
  editingOptionId.value = option.id
  optionForm.value = { code: option.code, label: option.label, sort_order: option.sort_order }
  optionDialog.value = true
}
async function submitOption() {
  try {
    await optionFormRef.value.validate()
  } catch {
    return
  }
  try {
    if (editingOptionId.value) {
      await updateSizeOption(editingOptionId.value, optionForm.value)
      ElMessage.success('更新成功')
    } else {
      await createSizeOption({ ...optionForm.value, size_group_id: currentGroupId.value })
      ElMessage.success('新增成功')
    }
    optionDialog.value = false
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}
async function handleDeleteOption(option) {
  await ElMessageBox.confirm(`確定要刪除尺碼「${option.label}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteSizeOption(option.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

const optionRules = {
  code: [{ required: true, message: '請輸入代號', trigger: 'blur' }],
  label: [{ required: true, message: '請輸入標籤', trigger: 'blur' }],
}

useDialogBodyLock(showDialog)
useDialogBodyLock(optionDialog)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">尺碼群組管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增尺碼組
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex gap-3">
        <el-input
          v-model="search"
          placeholder="搜尋代號或名稱..."
          clearable
          :disabled="loading"
          style="width: 300px"
          @keydown.enter.prevent="doSearch"
        >
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>
      <el-table
        v-loading="loading"
        :data="items"
        stripe
        row-key="id"
        :expand-row-keys="expandedRows"
        @expand-change="(row, expanded) => (expandedRows = expanded.map((r) => r.id))"
      >
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="px-8 py-2">
              <div class="mb-2 flex items-center justify-between">
                <span class="font-500 text-sm">尺碼選項</span>
                <el-button type="primary" @click="openAddOption(row.id)">
                  <el-icon><Plus /></el-icon>新增選項
                </el-button>
              </div>
              <el-table :data="row.options || []" size="small" border>
                <el-table-column prop="code" label="代號" width="100" />
                <el-table-column prop="label" label="標籤" width="120" />
                <el-table-column prop="sort_order" label="排序" width="80" />
                <el-table-column label="操作" width="150">
                  <template #default="{ row: opt }">
                    <el-button class="btn-gray" @click="openEditOption(opt, row.id)">修改</el-button>
                    <el-button class="btn-danger" @click="handleDeleteOption(opt)">刪除</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="code" label="代號" width="120" sortable />
        <el-table-column prop="name" label="名稱" sortable />
        <el-table-column label="選項數" width="100">
          <template #default="{ row }">{{ row.options?.length || 0 }}</template>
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

    <!-- 尺碼組 Dialog -->
    <el-dialog v-model="showDialog" :title="dialogTitle" width="480px" class="crud-dialog" :close-on-click-modal="false">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="110px" size="large">
        <el-form-item label="代號" prop="code"
          ><el-input v-model="form.code" :maxlength="1" :disabled="!!editingId && !hasPermission('edit-master-code')"
        /></el-form-item>
        <el-form-item label="名稱" prop="name"><el-input v-model="form.name" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>

    <!-- 尺碼選項 Dialog -->
    <el-dialog
      v-model="optionDialog"
      :title="editingOptionId ? '修改尺碼選項' : '新增尺碼選項'"
      width="420px"
      class="crud-dialog"
      :close-on-click-modal="false"
    >
      <el-form v-enter-next ref="optionFormRef" :model="optionForm" :rules="optionRules" label-width="110px" size="large">
        <el-form-item label="代號" prop="code"><el-input v-model="optionForm.code" :disabled="!!editingOptionId" /></el-form-item>
        <el-form-item label="標籤" prop="label"><el-input v-model="optionForm.label" /></el-form-item>
        <el-form-item label="排序"><el-input-number v-model="optionForm.sort_order" :min="0" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="optionDialog = false">取消</el-button>
        <el-button type="primary" @click="submitOption">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>
