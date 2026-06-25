<script setup>
import { getMenuSettings, updateMenuSettings } from '@/api/admin'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { DISABLED_PAGE_KEYS } from '@/config/disabledPages'

const permissionStore = usePermissionStore()

const tree = ref([])
const loading = ref(false)
const saving = ref(false)
const isDirty = ref(false)
const editingId = ref(null)
const editingValue = ref('')
const editingInputRef = ref(null)
const treeRef = ref(null)

// 與 TheSidebar 一致：濾掉暫停用頁面，避免使用者拖曳/重新命名尚未開發的項目（如儀表板）
function filterDisabled(nodes) {
  return (nodes || []).filter((n) => !DISABLED_PAGE_KEYS.has(n.key)).map((n) => ({ ...n, children: filterDisabled(n.children) }))
}

async function fetchData() {
  loading.value = true
  try {
    const res = await getMenuSettings()
    tree.value = filterDisabled(res.Data || [])
    isDirty.value = false
    editingId.value = null
  } finally {
    loading.value = false
  }
}

// 父層拖父層、子層在同 parent 內拖；任何 inner（變父層）一律禁止
function allowDrop(draggingNode, dropNode, type) {
  if (type === 'inner') return false
  // dropNode 必須與 draggingNode 同層；且兩者 parent_id 相同
  if (draggingNode.level !== dropNode.level) return false
  const dragParent = draggingNode.data.parent_id ?? null
  const dropParent = dropNode.data.parent_id ?? null
  return dragParent === dropParent
}

function allowDrag() {
  return true
}

function onDrop() {
  isDirty.value = true
}

async function startEdit(node) {
  editingId.value = node.id
  editingValue.value = node.name
  await nextTick()
  editingInputRef.value?.focus?.()
}

function cancelEdit() {
  editingId.value = null
  editingValue.value = ''
}

function commitEdit(node) {
  const next = (editingValue.value || '').trim()
  if (!next) {
    ElMessage.warning('名稱不可為空')
    return
  }
  if (next.length > 100) {
    ElMessage.warning('名稱長度需在 100 字以內')
    return
  }
  if (next !== node.name) {
    node.name = next
    isDirty.value = true
  }
  editingId.value = null
  editingValue.value = ''
}

function flatten(nodes, parentId = null) {
  const out = []
  nodes.forEach((n, idx) => {
    out.push({
      id: n.id,
      name: n.name,
      sort: idx + 1,
      parent_id: parentId,
    })
    if (n.children && n.children.length) {
      out.push(...flatten(n.children, n.id))
    }
  })
  return out
}

async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const items = flatten(tree.value)
    await updateMenuSettings(items)
    ElMessage.success('已儲存')
    isDirty.value = false
    // 同步刷新 sidebar
    permissionStore.refreshMenu()
    // 重新拉一次以拿到後端排序後的最新狀態
    await fetchData()
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '儲存失敗')
  } finally {
    saving.value = false
  }
}

async function reset() {
  if (!isDirty.value) return
  try {
    await ElMessageBox.confirm('未儲存的變更將會被捨棄，確定還原？', '提示', { type: 'warning' })
  } catch {
    return
  }
  fetchData()
}

onMounted(() => {
  fetchData()
})
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">選單設定</h2>
      <div class="flex gap-2">
        <el-button v-if="isDirty" @click="reset">還原</el-button>
        <el-button type="primary" :disabled="!isDirty" :loading="saving" @click="save">
          <el-icon><Check /></el-icon>儲存
        </el-button>
      </div>
    </div>

    <div class="tree-wrapper" v-loading="loading">
      <el-tree
        ref="treeRef"
        :data="tree"
        node-key="id"
        :props="{ label: 'name', children: 'children' }"
        draggable
        :allow-drag="allowDrag"
        :allow-drop="allowDrop"
        default-expand-all
        :expand-on-click-node="false"
        @node-drop="onDrop"
      >
        <template #default="{ node, data }">
          <el-icon class="drag-icon" title="可拖曳調整順序">
            <DragHandle />
          </el-icon>
          <div class="node-row">
            <template v-if="editingId === data.id">
              <el-input
                ref="editingInputRef"
                v-model="editingValue"
                size="small"
                class="edit-input"
                maxlength="100"
                @click.stop
                @keydown.enter.prevent.stop="commitEdit(data)"
                @keydown.esc.prevent.stop="cancelEdit"
                @blur="commitEdit(data)"
              />
            </template>
            <template v-else>
              <span class="node-label">{{ data.name }}</span>
              <el-icon class="edit-icon" @click.stop="startEdit(data)">
                <EditPen />
              </el-icon>
            </template>
          </div>
        </template>
      </el-tree>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.tree-wrapper {
  background: #fff;
  border-radius: 8px;
  border: 1px solid #e8e8e8;
  padding: 16px;
  min-height: 240px;
}

.node-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.node-label {
  font-size: 14px;
}

.edit-icon {
  color: #909399;
  cursor: pointer;
  font-size: 15px;
  transition: color 0.15s;

  &:hover {
    color: #6366f1;
  }
}

.edit-input {
  width: 200px;
}

:deep(.el-tree) {
  --el-tree-node-content-height: 36px;
  background: transparent;

  .el-tree-node__content {
    border-radius: 6px;
    transition: background 0.15s;

    // 拖曳 icon 用 flex order 排到展開箭頭(order:0)之前
    .drag-icon {
      order: -1;
      margin-right: 4px;
      color: #c0c4cc;
      cursor: grab;
      font-size: 16px;
    }

    &:hover {
      background: #f5f5f5;
    }
  }

  // 第一層加粗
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
