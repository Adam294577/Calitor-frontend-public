<route lang="yaml">
meta:
  layout: login
</route>

<script setup>
import { User, Lock } from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/useAuthStore'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { login } from '@/api/admin'

const router = useRouter()
const authStore = useAuthStore()
const permissionStore = usePermissionStore()

const form = reactive({
  account: import.meta.env.DEV ? import.meta.env.VITE_DEV_ACCOUNT || '' : '',
  password: import.meta.env.DEV ? import.meta.env.VITE_DEV_PASSWORD || '' : '',
})
const loading = ref(false)
const formRef = ref(null)

const rules = {
  account: [{ required: true, message: '請輸入帳號', trigger: 'blur' }],
  password: [{ required: true, message: '請輸入密碼', trigger: 'blur' }],
}

async function handleLogin() {
  try {
    await formRef.value.validate()
  } catch {
    return
  }
  loading.value = true
  try {
    const res = await login(form.account, form.password)
    authStore.setAuth(res.Data)
    // 先把 menu 載完再進首頁，避免切換帳號時 sidebar 空白
    try {
      await permissionStore.refreshMenu(true)
    } catch (err) {
      console.warn('[login] refreshMenu failed, sidebar will retry on mount', err)
    }
    router.push('/')
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '登入失敗')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-card">
    <h2 class="login-title">CALITOR</h2>
    <p class="login-subtitle">後台管理系統</p>
    <el-form ref="formRef" :model="form" :rules="rules" @keyup.enter="handleLogin">
      <el-form-item prop="account">
        <el-input v-model="form.account" placeholder="帳號" :prefix-icon="User" size="large" />
      </el-form-item>
      <el-form-item prop="password">
        <el-input v-model="form.password" class="password-input" placeholder="密碼" :prefix-icon="Lock" size="large" autocomplete="new-password" />
      </el-form-item>
      <el-button type="primary" size="large" class="login-btn" :loading="loading" @click="handleLogin"> 登入 </el-button>
    </el-form>
  </div>
</template>

<style lang="scss" scoped>
.login-card {
  width: 400px;
  padding: 40px;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 20px 60px rgb(0 0 0 / 15%);
}

.login-title {
  text-align: center;
  font-size: 28px;
  font-weight: 700;
  color: #6366f1;
  margin: 0 0 4px;
  letter-spacing: 3px;
}

.login-subtitle {
  text-align: center;
  color: #999;
  margin: 0 0 32px;
  font-size: 14px;
}

.login-btn {
  width: 100%;
  margin-top: 8px;
}

.password-input :deep(input) {
  -webkit-text-security: disc;
}
</style>
