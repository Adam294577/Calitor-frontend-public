<script setup>
import { getAccounts, createAccount, updateAccount, disableAccount, resetAccountPassword, getRoles } from '@/api/admin'
import { useAuthStore } from '@/stores/useAuthStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'

const authStore = useAuthStore()
const optionsStore = useOptionsStore()
const { hasPermission } = usePermissionStore()

function canResetPassword(row) {
  return authStore.user?.id === row.id || hasPermission('accounts.reset_password')
}
const accounts = ref([])
const roles = ref([])
const loading = ref(false)
const showDialog = ref(false)
const dialogTitle = ref('新增帳號')
const editingId = ref(null)
const formRef = ref(null)

const searchText = ref('')
const activeSearch = ref('')
const filteredAccounts = computed(() => {
  const q = activeSearch.value.trim().toLowerCase()
  if (!q) return accounts.value
  return accounts.value.filter((a) => (a.account || '').toLowerCase().includes(q) || (a.name || '').toLowerCase().includes(q))
})
async function doSearch() {
  await fetchData()
  activeSearch.value = searchText.value
}
function resetSearch() {
  searchText.value = ''
  activeSearch.value = ''
}

const form = ref({
  account: '',
  name: '',
  password: '',
  role_ids: [],
})

const rules = {
  account: [{ required: true, message: '請輸入帳號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入名稱', trigger: 'blur' }],
  password: [{ required: true, message: '請輸入密碼', trigger: 'blur' }],
  role_ids: [{ required: true, message: '請選擇角色', trigger: 'change', type: 'array', min: 1 }],
}

async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    // 個別容錯:任一 endpoint 沒權限不應拖垮另一個
    const [accountRes, roleRes] = await Promise.allSettled([getAccounts(), getRoles()])
    if (accountRes.status === 'fulfilled') accounts.value = accountRes.value.Data
    if (roleRes.status === 'fulfilled') roles.value = roleRes.value.Data
  } finally {
    loading.value = false
  }
}

async function refreshRoles() {
  const res = await getRoles()
  roles.value = res.Data
}

async function openCreate() {
  dialogTitle.value = '新增帳號'
  editingId.value = null
  form.value = { account: '', name: '', password: '', role_ids: [] }
  await refreshRoles()
  showDialog.value = true
}

async function openEdit(row) {
  dialogTitle.value = '修改帳號'
  editingId.value = row.id
  form.value = { account: row.account, name: row.name, password: '', role_ids: row.role_ids || [] }
  await refreshRoles()
  showDialog.value = true
}

async function submitForm() {
  await formRef.value.validate()
  try {
    if (editingId.value) {
      const data = { account: form.value.account, name: form.value.name, role_ids: form.value.role_ids }
      await updateAccount(editingId.value, data)
      ElMessage.success('更新成功')
    } else {
      await createAccount(form.value)
      ElMessage.success('新增成功')
    }
    showDialog.value = false
    fetchData()
    optionsStore.invalidate()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

async function toggleDisable(row) {
  const action = row.is_disabled ? '啟用' : '停權'
  await ElMessageBox.confirm(`確定要${action}帳號「${row.account}」嗎？`, '確認', { type: 'warning' })
  try {
    await disableAccount(row.id, !row.is_disabled)
    ElMessage.success(`${action}成功`)
    fetchData()
    optionsStore.invalidate()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

// 重設密碼
const showResetPassword = ref(false)
const resetPasswordTarget = ref(null)
const resetPasswordFormRef = ref(null)
const resetPasswordForm = ref({ new_password: '', confirm_password: '' })

const resetPasswordRules = {
  new_password: [
    { required: true, message: '請輸入新密碼', trigger: 'blur' },
    { min: 3, message: '密碼至少 3 個字元', trigger: 'blur' },
  ],
  confirm_password: [
    { required: true, message: '請再次輸入密碼', trigger: 'blur' },
    {
      validator: (rule, value, callback) => {
        if (value !== resetPasswordForm.value.new_password) {
          callback(new Error('兩次密碼不一致'))
        } else {
          callback()
        }
      },
      trigger: 'blur',
    },
  ],
}

function openResetPassword(row) {
  resetPasswordTarget.value = row
  resetPasswordForm.value = { new_password: '', confirm_password: '' }
  showResetPassword.value = true
}

async function submitResetPassword() {
  await resetPasswordFormRef.value.validate()
  try {
    await resetAccountPassword(resetPasswordTarget.value.id, resetPasswordForm.value.new_password)
    ElMessage.success('密碼重設成功')
    showResetPassword.value = false
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

useDialogBodyLock(showDialog)
useDialogBodyLock(showResetPassword)
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">帳號管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增帳號
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex gap-3">
        <el-input
          v-model="searchText"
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
      <el-table v-loading="loading" :data="filteredAccounts" stripe>
        <el-table-column prop="account" label="帳號" width="120" />
        <el-table-column prop="name" label="名稱" width="120" />
        <el-table-column label="角色" min-width="150">
          <template #default="{ row }">
            <el-tag v-for="name in row.role_names || []" :key="name" size="small" class="mr-1">{{ name }}</el-tag>
            <span v-if="!row.role_names?.length">-</span>
          </template>
        </el-table-column>
        <el-table-column label="狀態" width="80">
          <template #default="{ row }">
            <el-tag :type="row.is_disabled ? 'danger' : 'success'" size="small">
              {{ row.is_disabled ? '已停權' : '正常' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="超級" width="60" align="center">
          <template #default="{ row }">
            <el-icon v-if="row.is_super" color="#67c23a" size="18"><Check /></el-icon>
          </template>
        </el-table-column>
        <el-table-column label="操作" min-width="300">
          <template #default="{ row }">
            <template v-if="row.is_super">
              <!-- 超級帳號：只有本人能編輯自己和重設密碼 -->
              <template v-if="authStore.user?.id === row.id">
                <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
                <el-button class="btn-gray" @click="openResetPassword(row)">重設密碼</el-button>
              </template>
            </template>
            <template v-else>
              <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
              <el-button class="btn-gray" :disabled="!canResetPassword(row)" @click="openResetPassword(row)">重設密碼</el-button>
              <el-button :class="row.is_disabled ? 'btn-gray' : 'btn-danger'" @click="toggleDisable(row)">
                {{ row.is_disabled ? '啟用' : '停權' }}
              </el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="showDialog" :title="dialogTitle" width="480px" class="crud-dialog" :close-on-click-modal="false">
      <el-form v-enter-next ref="formRef" :model="form" :rules="editingId ? {} : rules" label-width="110px" size="large">
        <el-form-item label="帳號" prop="account">
          <el-input v-model="form.account" :disabled="!!editingId" />
        </el-form-item>
        <el-form-item label="名稱" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item v-if="!editingId" label="密碼" prop="password">
          <el-input v-model="form.password" class="password-input" autocomplete="new-password" />
        </el-form-item>
        <el-form-item label="角色" prop="role_ids">
          <el-select v-model="form.role_ids" multiple placeholder="請選擇角色">
            <el-option v-for="role in roles.filter((r) => r.name !== 'admin')" :key="role.id" :label="role.name" :value="role.id" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="showResetPassword" title="重設密碼" width="480px" class="crud-dialog" :close-on-click-modal="false">
      <p class="mb-4">
        帳號：<strong>{{ resetPasswordTarget?.account }}</strong
        >（{{ resetPasswordTarget?.name }}）
      </p>
      <el-form v-enter-next ref="resetPasswordFormRef" :model="resetPasswordForm" :rules="resetPasswordRules" label-width="138px" size="large">
        <el-form-item label="新密碼" prop="new_password">
          <el-input v-model="resetPasswordForm.new_password" class="password-input" autocomplete="new-password" />
        </el-form-item>
        <el-form-item label="確認密碼" prop="confirm_password">
          <el-input v-model="resetPasswordForm.confirm_password" class="password-input" autocomplete="new-password" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showResetPassword = false">取消</el-button>
        <el-button type="primary" @click="submitResetPassword">確認</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style lang="scss" scoped>
.password-input :deep(input) {
  -webkit-text-security: disc;
}
</style>
