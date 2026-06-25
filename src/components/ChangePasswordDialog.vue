<script setup>
import { changePassword } from '@/api/admin'

const visible = defineModel({ type: Boolean, default: false })

const formRef = ref(null)
const form = ref({ old_password: '', new_password: '', confirm_password: '' })

const rules = {
  old_password: [{ required: true, message: '請輸入舊密碼', trigger: 'blur' }],
  new_password: [
    { required: true, message: '請輸入新密碼', trigger: 'blur' },
    { min: 3, message: '密碼至少 3 個字元', trigger: 'blur' },
  ],
  confirm_password: [
    { required: true, message: '請再次輸入新密碼', trigger: 'blur' },
    {
      validator: (rule, value, callback) => {
        if (value !== form.value.new_password) callback(new Error('兩次輸入的密碼不一致'))
        else callback()
      },
      trigger: 'blur',
    },
  ],
}

watch(visible, (val) => {
  if (val) form.value = { old_password: '', new_password: '', confirm_password: '' }
})

async function submitPassword() {
  await formRef.value.validate()
  try {
    await changePassword(form.value.old_password, form.value.new_password)
    ElMessage.success('密碼修改成功')
    visible.value = false
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '密碼修改失敗')
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="修改密碼" width="400px">
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <el-form-item label="舊密碼" prop="old_password">
        <el-input v-model="form.old_password" class="password-input" autocomplete="new-password" />
      </el-form-item>
      <el-form-item label="新密碼" prop="new_password">
        <el-input v-model="form.new_password" class="password-input" autocomplete="new-password" />
      </el-form-item>
      <el-form-item label="確認密碼" prop="confirm_password">
        <el-input v-model="form.confirm_password" class="password-input" autocomplete="new-password" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" @click="submitPassword">確認</el-button>
    </template>
  </el-dialog>
</template>

<style lang="scss" scoped>
.password-input :deep(input) {
  -webkit-text-security: disc;
}
</style>
