<script setup>
import { getRoles, getPermissionTree, getRolePermissions, updateRolePermissions, getMe } from '@/api/admin'
import { useAuthStore } from '@/stores/useAuthStore'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { DISABLED_PAGE_KEYS } from '@/config/disabledPages'

const authStore = useAuthStore()
const permissionStore = usePermissionStore()

const SUPER_ONLY_KEYS = new Set(['roles', 'roles.view', 'roles.edit', 'permissions', 'permissions.view', 'permissions.edit'])
const roles = ref([])
const permissionTree = ref([])
const selectedRoleId = ref(null)
const treeRef = ref(null)
const loading = ref(false)
const treeLoading = ref(false)

const isAdminRole = computed(() => {
  const role = roles.value.find((r) => r.id === selectedRoleId.value)
  return role?.name === 'admin'
})

const treeProps = {
  label: 'name',
  children: 'children',
  disabled: (data) => {
    if (isAdminRole.value) return true
    if (!permissionStore.hasPermission('permissions.edit')) return true
    if (SUPER_ONLY_KEYS.has(data.key) && !authStore.user?.is_super) return true
    return false
  },
}

function filterDisabled(nodes) {
  return nodes
    .filter((node) => !DISABLED_PAGE_KEYS.has(node.key))
    .map((node) => (node.children ? { ...node, children: filterDisabled(node.children) } : node))
}

async function fetchData() {
  if (loading.value) return
  loading.value = true
  try {
    const [rolesRes, treeRes] = await Promise.all([getRoles(), getPermissionTree()])
    roles.value = rolesRes.Data
    permissionTree.value = filterDisabled(treeRes.Data || [])
  } finally {
    loading.value = false
  }
}

function getLeafIds(nodes) {
  const leafIds = new Set()
  function walk(list) {
    for (const node of list) {
      if (node.children && node.children.length > 0) {
        walk(node.children)
      } else {
        leafIds.add(node.id)
      }
    }
  }
  walk(nodes)
  return leafIds
}

const isDirty = ref(false)
let originalKeys = []
let isLoadingRole = false

function snapshotKeys() {
  if (!treeRef.value) return
  originalKeys = [...treeRef.value.getCheckedKeys(), ...treeRef.value.getHalfCheckedKeys()].sort()
}

function checkDirty() {
  if (isLoadingRole || !treeRef.value) return
  const current = [...treeRef.value.getCheckedKeys(), ...treeRef.value.getHalfCheckedKeys()].sort()
  isDirty.value = JSON.stringify(current) !== JSON.stringify(originalKeys)
}

async function selectRole(roleId) {
  if (roleId === selectedRoleId.value) return
  if (isDirty.value) {
    try {
      await ElMessageBox.confirm('尚未儲存的變更將會被捨棄，確定切換？', '提示', { type: 'warning' })
    } catch {
      return
    }
  }
  selectedRoleId.value = roleId
  onRoleChange(roleId)
}

async function onRoleChange(roleId) {
  isLoadingRole = true
  treeLoading.value = true
  isDirty.value = false
  if (!roleId) {
    isLoadingRole = false
    treeLoading.value = false
    return
  }
  try {
    const res = await getRolePermissions(roleId)
    const permIds = res.Data || []
    const leafIds = getLeafIds(permissionTree.value)
    const leafChecked = permIds.filter((id) => leafIds.has(id))
    await nextTick()
    treeRef.value?.setCheckedKeys(leafChecked)
  } catch (err) {
    ElMessage.error('載入角色權限失敗')
    console.error('permissions onRoleChange error', err)
    await nextTick()
    treeRef.value?.setCheckedKeys([])
  }
  await nextTick()
  snapshotKeys()
  isLoadingRole = false
  treeLoading.value = false
}

async function savePermissions() {
  if (!selectedRoleId.value) return
  const checkedKeys = treeRef.value.getCheckedKeys()
  try {
    await updateRolePermissions(selectedRoleId.value, checkedKeys)
    ElMessage.success('權限設定成功')
    isDirty.value = false
    snapshotKeys()
    // 如果修改的是當前使用者的角色，刷新 token
    if (authStore.user?.role_ids?.includes(selectedRoleId.value)) {
      try {
        const res = await getMe()
        authStore.setUserInfo(res.Data)
      } catch {
        /* ignore */
      }
    }
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '操作失敗')
  }
}

onMounted(() => {
  fetchData()
})
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">權限設定</h2>
    </div>

    <div class="perm-container" v-loading="loading">
      <!-- 左側：角色選擇 -->
      <div class="role-panel">
        <div class="panel-header">角色列表</div>
        <div class="role-list">
          <div v-for="role in roles" :key="role.id" class="role-item" :class="{ active: selectedRoleId === role.id }" @click="selectRole(role.id)">
            <el-icon :size="16"><UserFilled /></el-icon>
            <span>{{ role.name }}</span>
          </div>
          <div v-if="!roles.length" class="empty-hint">尚無角色</div>
        </div>
        <div v-if="permissionStore.hasPermission('permissions.edit') && !isAdminRole && isDirty" class="role-footer">
          <el-button type="primary" class="save-btn" @click="savePermissions">
            <el-icon><Check /></el-icon>儲存權限
          </el-button>
        </div>
      </div>

      <!-- 右側：權限樹 -->
      <div class="tree-panel">
        <div class="panel-header">
          <span>權限項目</span>
        </div>
        <div class="tree-body" v-loading="treeLoading">
          <template v-if="!selectedRoleId">
            <div class="empty-hint">請先選擇角色</div>
          </template>
          <template v-else-if="permissionTree.length">
            <el-tree
              ref="treeRef"
              :data="permissionTree"
              :props="treeProps"
              show-checkbox
              node-key="id"
              default-expand-all
              :expand-on-click-node="false"
              @check-change="checkDirty"
            />
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.perm-container {
  display: flex;
  gap: 16px;
  height: calc(100vh - 120px);
}

.role-panel {
  width: 200px;
  flex-shrink: 0;
  background: #fff;
  border-radius: 8px;
  border: 1px solid #e8e8e8;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tree-panel {
  flex: 1;
  min-width: 0;
  background: #fff;
  border-radius: 8px;
  border: 1px solid #e8e8e8;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  font-weight: 600;
  font-size: 14px;
  color: #303133;
  border-bottom: 1px solid #ebeef5;
  background: #fafafa;
}

.role-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

.role-footer {
  padding: 12px;
  border-top: 1px solid #ebeef5;
}

.save-btn {
  width: 100%;
  font-weight: 600;
  height: 38px;
  font-size: 14px;
}

.role-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
  color: #555;
  transition: all 0.15s;

  &:hover {
    background: #f5f5f5;
    color: #333;
  }

  &.active {
    background: #6366f1;
    color: #fff;

    .el-icon {
      color: #fff;
    }
  }
}

.tree-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
}

.empty-hint {
  color: #999;
  font-size: 13px;
  text-align: center;
  padding: 32px 0;
}

:deep(.el-tree) {
  --el-tree-node-content-height: 36px;
  background: transparent;

  .el-tree-node__content {
    border-radius: 6px;
    transition: background 0.15s;

    &:hover {
      background: #f5f5f5;
    }
  }

  .el-tree-node__label {
    font-size: 14px;
  }

  // 第一層（頂層群組）加粗
  > .el-tree-node > .el-tree-node__content .el-tree-node__label {
    font-weight: 600;
    color: #303133;
  }

  // 第二層
  > .el-tree-node > .el-tree-node__children > .el-tree-node > .el-tree-node__content .el-tree-node__label {
    font-weight: 500;
    color: #606266;
  }
}
</style>
