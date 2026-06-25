<script setup>
import { getBanks, createBank, updateBank, deleteBank } from '@/api/masterData'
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
  api: { list: getBanks, create: createBank, update: updateBank, delete: deleteBank },
  label: '銀行帳號',
  emptyForm: () => ({ account_no: '', name: '', phone: '', contact_person: '', balance: 0, balance_date: '' }),
  mapEditRow: (row) => ({
    account_no: row.account_no,
    name: row.name,
    phone: row.phone || '',
    contact_person: row.contact_person || '',
    balance: row.balance || 0,
    balance_date: row.balance_date || '',
  }),
  manualSearch: true,
})

const rules = {
  account_no: [{ required: true, message: '請輸入帳號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入名稱', trigger: 'blur' }],
}

useDialogBodyLock(showDialog)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">銀行帳號管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增銀行帳號
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex gap-3">
        <el-input
          v-model="search"
          placeholder="搜尋帳號或名稱..."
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
        <el-table-column prop="account_no" label="銀行帳號" width="200" sortable />
        <el-table-column prop="name" label="銀行名稱" sortable />
        <el-table-column prop="phone" label="電話" width="150" />
        <el-table-column prop="contact_person" label="承辦人" width="120" />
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

    <el-dialog v-model="showDialog" :title="dialogTitle" width="520px" class="crud-dialog" :close-on-click-modal="false">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="125px" size="large">
        <el-form-item label="銀行帳號" prop="account_no">
          <el-input v-model="form.account_no" :disabled="!!editingId && !hasPermission('edit-master-code')" />
        </el-form-item>
        <el-form-item label="銀行名稱" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="銀行電話">
          <el-input v-model="form.phone" />
        </el-form-item>
        <el-form-item label="承辦人">
          <el-input v-model="form.contact_person" />
        </el-form-item>
        <el-form-item label="結餘金額">
          <el-input-number v-model="form.balance" :precision="2" style="width: 200px" />
        </el-form-item>
        <el-form-item label="結餘日期">
          <el-input v-model="form.balance_date" placeholder="YYYYMMDD" style="width: 200px" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>
