<script setup>
import { getProductBrands, createProductBrand, updateProductBrand, deleteProductBrand } from '@/api/masterData'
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
  api: { list: getProductBrands, create: createProductBrand, update: updateProductBrand, delete: deleteProductBrand },
  label: '品牌',
  emptyForm: () => ({ code: '', name: '', is_active: true }),
  mapEditRow: (row) => ({ code: row.code, name: row.name, is_active: row.is_active }),
  manualSearch: true,
})

const rules = {
  code: [{ required: true, message: '請輸入代號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入名稱', trigger: 'blur' }],
}

useDialogBodyLock(showDialog)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">品牌管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增品牌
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
      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="code" label="代號" width="150" sortable />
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
          @current-change="handlePageChange"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <el-dialog v-model="showDialog" :title="dialogTitle" width="480px" class="crud-dialog" :close-on-click-modal="false">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="110px" size="large">
        <el-form-item label="代號" prop="code"
          ><el-input v-model="form.code" :maxlength="5" :disabled="!!editingId && !hasPermission('edit-master-code')"
        /></el-form-item>
        <el-form-item label="名稱" prop="name"><el-input v-model="form.name" /></el-form-item>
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
