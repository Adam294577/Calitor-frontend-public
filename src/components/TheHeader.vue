<script setup>
import { useAuthStore } from '@/stores/useAuthStore'
import { changePassword } from '@/api/admin'

const router = useRouter()
const authStore = useAuthStore()

const showPasswordDialog = ref(false)
const passwordForm = ref({
  old_password: '',
  new_password: '',
  confirm_password: '',
})
const passwordFormRef = ref(null)

const passwordRules = {
  old_password: [{ required: true, message: '請輸入舊密碼', trigger: 'blur' }],
  new_password: [
    { required: true, message: '請輸入新密碼', trigger: 'blur' },
    { min: 3, message: '密碼至少 3 個字元', trigger: 'blur' },
  ],
  confirm_password: [
    { required: true, message: '請再次輸入新密碼', trigger: 'blur' },
    {
      validator: (rule, value, callback) => {
        if (value !== passwordForm.value.new_password) {
          callback(new Error('兩次輸入的密碼不一致'))
        } else {
          callback()
        }
      },
      trigger: 'blur',
    },
  ],
}

function handleCommand(command) {
  if (command === 'password') {
    showPasswordDialog.value = true
    passwordForm.value = { old_password: '', new_password: '', confirm_password: '' }
  } else if (command === 'logout') {
    authStore.logout()
    router.push('/login')
  }
}

async function submitPassword() {
  await passwordFormRef.value.validate()
  try {
    await changePassword(passwordForm.value.old_password, passwordForm.value.new_password)
    ElMessage.success('密碼修改成功')
    showPasswordDialog.value = false
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '密碼修改失敗')
  }
}
</script>

<template>
  <header class="the-header">
    <div class="header-right">
      <el-dropdown @command="handleCommand">
        <span class="user-info">
          {{ authStore.user?.name }}
          <el-icon><ArrowDown /></el-icon>
        </span>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="password">
              <el-icon><Lock /></el-icon>修改密碼
            </el-dropdown-item>
            <el-dropdown-item command="logout" divided>
              <el-icon><SwitchButton /></el-icon>登出
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
  </header>

  <el-dialog v-model="showPasswordDialog" title="修改密碼" width="400px">
    <el-form ref="passwordFormRef" :model="passwordForm" :rules="passwordRules" label-width="100px">
      <el-form-item label="舊密碼" prop="old_password">
        <el-input v-model="passwordForm.old_password" class="password-input" autocomplete="new-password" />
      </el-form-item>
      <el-form-item label="新密碼" prop="new_password">
        <el-input v-model="passwordForm.new_password" class="password-input" autocomplete="new-password" />
      </el-form-item>
      <el-form-item label="確認密碼" prop="confirm_password">
        <el-input v-model="passwordForm.confirm_password" class="password-input" autocomplete="new-password" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="showPasswordDialog = false">取消</el-button>
      <el-button type="primary" @click="submitPassword">確認</el-button>
    </template>
  </el-dialog>
</template>

<style lang="scss" scoped>
.the-header {
  height: 60px;
  min-height: 60px;
  background: #fff;
  border-bottom: 1px solid #e8e8e8;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0 24px;
}

.header-right {
  display: flex;
  align-items: center;
}

.user-info {
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  font-size: 14px;
  color: #333;
}

.password-input :deep(input) {
  -webkit-text-security: disc;
}
</style>
