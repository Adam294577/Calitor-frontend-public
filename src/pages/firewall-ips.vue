<script setup>
import { getFirewallIPs, createFirewallIP, updateFirewallIP, deleteFirewallIP } from '@/api/systemSettings'
import { useCrudTable } from '@/hooks/useCrudTable'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'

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
} = useCrudTable({
  api: { list: getFirewallIPs, create: createFirewallIP, update: updateFirewallIP, delete: deleteFirewallIP },
  label: '防火牆IP',
  emptyForm: () => ({ ip: '', name: '', note: '', is_active: true, _source: 'manual' }),
  mapEditRow: (row) => ({
    ip: row.ip,
    name: row.name,
    note: row.note || '',
    is_active: row.is_active,
    _source: row.source,
  }),
  manualSearch: true,
})

const rules = {
  ip: [{ required: true, message: '請輸入 IP 或 CIDR', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入標籤', trigger: 'blur' }],
}

const isEnvRow = (row) => row.source === 'env'
useDialogBodyLock(showDialog)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">防火牆 IP 管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增防火牆 IP
      </el-button>
    </div>

    <el-alert type="info" :closable="false" class="mb-3">
      同仁無法登入時,可請對方前往 https://www.whatismyip.com.tw/en/ 查詢其公網 IP,再由此頁新增。
    </el-alert>

    <el-card>
      <div class="mb-4 flex gap-3">
        <el-input
          v-model="search"
          placeholder="搜尋 IP 或標籤..."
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
        <el-table-column prop="ip" label="IP / CIDR" width="220" sortable />
        <el-table-column prop="name" label="標籤" sortable />
        <el-table-column prop="note" label="備註" />
        <el-table-column label="來源" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.source === 'env'" type="warning">環境變數</el-tag>
            <el-tag v-else type="success">手動</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="啟用" width="90">
          <template #default="{ row }">
            <el-tag :type="row.is_active ? 'success' : 'info'">
              {{ row.is_active ? '啟用' : '停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="200">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-tooltip v-if="isEnvRow(row)" content="環境變數來源,無法刪除" placement="top">
              <span>
                <el-button class="btn-danger" disabled>刪除</el-button>
              </span>
            </el-tooltip>
            <el-button v-else class="btn-danger" @click="handleDelete(row)">刪除</el-button>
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
      <el-alert v-if="form._source === 'env'" type="warning" :closable="false" class="mb-3">
        此筆為環境變數來源,IP 不可修改;若要移除請調整部署環境變數後重啟。
      </el-alert>
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="125px" size="large">
        <el-form-item label="IP / CIDR" prop="ip">
          <el-input v-model="form.ip" :disabled="form._source === 'env'" placeholder="例:203.0.113.1 或 203.0.113.0/24" />
        </el-form-item>
        <el-form-item label="標籤" prop="name">
          <el-input v-model="form.name" placeholder="例:太平總部、台北辦公室" />
        </el-form-item>
        <el-form-item label="備註">
          <el-input v-model="form.note" type="textarea" :rows="2" />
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
