<script setup>
import { getCurrencies, createCurrency, updateCurrency, deleteCurrency } from '@/api/masterData'
import { useCrudTable } from '@/hooks/useCrudTable'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { useOptionsStore } from '@/stores/useOptionsStore'

const { hasPermission } = usePermissionStore()
const optionsStore = useOptionsStore()

// 幣別 master 變動時讓 optionsStore 失效,確保採購/進貨/商品頁下次開 dialog 重抓最新 rate/extra
function invalidateOptions() {
  optionsStore.invalidate()
}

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
  api: { list: getCurrencies, create: createCurrency, update: updateCurrency, delete: deleteCurrency },
  label: '幣別',
  emptyForm: () => ({ code: '', name: '', symbol: '', exchange_rate: 1, extra: 0, is_active: true }),
  mapEditRow: (row) => ({
    code: row.code,
    name: row.name,
    symbol: row.symbol || '',
    exchange_rate: Number(row.exchange_rate ?? 1),
    extra: Number(row.extra ?? 0),
    is_active: row.is_active !== false,
  }),
  manualSearch: true,
  afterSubmit: invalidateOptions,
  afterDelete: invalidateOptions,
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
      <h2 class="font-600 text-xl">幣別管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增幣別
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
        <el-table-column prop="code" label="代號" width="120" sortable />
        <el-table-column prop="name" label="名稱" min-width="140" sortable />
        <el-table-column prop="symbol" label="符號" width="80" align="center" />
        <el-table-column prop="exchange_rate" label="匯率" width="120" align="right" sortable>
          <template #default="{ row }">{{ Number(row.exchange_rate ?? 0).toFixed(4) }}</template>
        </el-table-column>
        <el-table-column prop="extra" label="額外費用" width="120" align="right" sortable>
          <template #default="{ row }">{{ Number(row.extra ?? 0).toFixed(2) }}</template>
        </el-table-column>
        <el-table-column prop="is_active" label="啟用" width="80" align="center">
          <template #default="{ row }">
            <el-tag v-if="row.is_active !== false" type="success" size="small">啟用</el-tag>
            <el-tag v-else type="info" size="small">停用</el-tag>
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

    <el-dialog v-model="showDialog" :title="dialogTitle" width="520px" class="crud-dialog" :close-on-click-modal="false">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="140px" size="large">
        <el-form-item label="代號" prop="code">
          <el-input v-model="form.code" :disabled="!!editingId && !hasPermission('edit-master-code')" />
        </el-form-item>
        <el-form-item label="名稱" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="符號">
          <el-input v-model="form.symbol" placeholder="如 ¥、$、NT$" />
        </el-form-item>
        <el-form-item label="匯率">
          <el-input-number v-model="form.exchange_rate" :min="0" :precision="4" :controls="false" style="width: 100%" />
          <div class="form-hint">進貨成本公式「原幣價 × 匯率 + 額外費用」中的匯率;本國幣設 1</div>
        </el-form-item>
        <el-form-item label="額外費用">
          <el-input-number v-model="form.extra" :min="0" :precision="2" :controls="false" style="width: 100%" />
          <div class="form-hint">運費或其他額外費用;預設 0</div>
        </el-form-item>
        <el-form-item label="啟用">
          <el-switch v-model="form.is_active" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.form-hint {
  margin-top: 2px;
  font-size: 12px;
  color: #909399;
  line-height: 1.4;
}
</style>
