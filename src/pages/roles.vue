<script setup>
import { getRoles, createRole, updateRole, deleteRole } from '@/api/admin'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'

const permissionStore = usePermissionStore()
const roles = ref([])
const loading = ref(false)
const showDialog = ref(false)
const dialogTitle = ref('新增角色')
const editingId = ref(null)
const formRef = ref(null)

const form = ref({
  name: '',
})

const rules = {
  name: [{ required: true, message: '請輸入角色名稱', trigger: 'blur' }],
}

async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    const res = await getRoles()
    roles.value = res.Data
  } finally {
    loading.value = false
  }
}

function openCreate() {
  dialogTitle.value = '新增角色'
  editingId.value = null
  form.value = { name: '' }
  showDialog.value = true
}

function openEdit(row) {
  dialogTitle.value = '修改角色'
  editingId.value = row.id
  form.value = { name: row.name }
  showDialog.value = true
}

async function submitForm() {
  await formRef.value.validate()
  try {
    if (editingId.value) {
      await updateRole(editingId.value, form.value)
      ElMessage.success('更新成功')
    } else {
      await createRole(form.value)
      ElMessage.success('新增成功')
    }
    showDialog.value = false
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

async function handleDelete(row) {
  await ElMessageBox.confirm(`確定要刪除角色「${row.name}」嗎？`, '確認', { type: 'warning' })
  try {
    await deleteRole(row.id)
    ElMessage.success('刪除成功')
    fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

useDialogBodyLock(showDialog)

onMounted(() => {
  fetchData()
})
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">角色管理</h2>
      <el-button v-if="permissionStore.hasPermission('roles.edit')" type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增角色
      </el-button>
    </div>

    <el-card>
      <el-table v-loading="loading" :data="roles" stripe>
        <el-table-column prop="id" label="ID" width="70" />
        <el-table-column prop="name" label="角色名稱">
          <template #default="{ row }">
            {{ row.name }}
            <el-tag v-if="row.name === 'admin'" type="warning" size="small" class="ml-2">超級管理員</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="permissionStore.hasPermission('roles.edit')" label="操作" width="200">
          <template #default="{ row }">
            <template v-if="row.name !== 'admin'">
              <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
              <el-button class="btn-danger" @click="handleDelete(row)">刪除</el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="showDialog" :title="dialogTitle" width="480px" class="crud-dialog" :close-on-click-modal="false">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="110px" size="large">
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
