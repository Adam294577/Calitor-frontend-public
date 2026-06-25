<script setup>
import { useAuthStore } from '@/stores/useAuthStore'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { menuMeta } from '@/router/menu'
import { DISABLED_PAGE_KEYS } from '@/config/disabledPages'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const permissionStore = usePermissionStore()

const COLLAPSED_KEY = 'calitor_sidebar_collapsed'

// expanded 不持久化：重整後只展開當前頁所屬父層（由下方 watch 處理）
const expanded = ref({})
const collapsed = ref(localStorage.getItem(COLLAPSED_KEY) === '1')
const parentRefs = ref({})

function setParentRef(key, el) {
  if (el) parentRefs.value[key] = el
  else delete parentRefs.value[key]
}

function toggleSidebar() {
  collapsed.value = !collapsed.value
  localStorage.setItem(COLLAPSED_KEY, collapsed.value ? '1' : '0')
}

// 同時只展開一個父層；點別的會把現有的關掉（與舊版行為一致）
function handleParentClick(itemKey) {
  if (collapsed.value) {
    collapsed.value = false
    localStorage.setItem(COLLAPSED_KEY, '0')
    expanded.value = { [itemKey]: true }
    nextTick(() => {
      parentRefs.value[itemKey]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  } else {
    const isOpen = !!expanded.value[itemKey]
    expanded.value = isOpen ? {} : { [itemKey]: true }
    if (!isOpen) {
      nextTick(() => {
        parentRefs.value[itemKey]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    }
  }
}

onMounted(() => {
  permissionStore.refreshMenu()
})

const menuItems = computed(() => {
  // 僅渲染 menuMeta 有登錄的 key；功能級權限（如 edit-master-code、accounts.reset_password）
  // 僅用於控管，不在 menu.js 登錄，不應出現在側欄。子層原已做此過濾，補上頂層同規則。
  return permissionStore.menuTree
    .filter((node) => !DISABLED_PAGE_KEYS.has(node.key) && permissionStore.hasPermission(node.key) && menuMeta[node.key])
    .map((node) => {
      const meta = menuMeta[node.key] || {}
      const children = (node.children || []).filter(
        (child) => !DISABLED_PAGE_KEYS.has(child.key) && permissionStore.hasPermission(child.key) && menuMeta[child.key],
      )
      return {
        key: node.key,
        label: node.name,
        icon: meta.icon,
        path: meta.path,
        children: children.map((child) => ({
          key: child.key,
          label: child.name,
          icon: (menuMeta[child.key] || {}).icon,
          path: (menuMeta[child.key] || {}).path,
        })),
      }
    })
})

function isActive(path) {
  return route.path === path
}

// 進到新頁時，自動把當前頁所屬父層設為「唯一展開」項目；其他關閉
watch(
  () => [menuItems.value, route.path],
  () => {
    for (const item of menuItems.value) {
      if (item.children?.some((c) => c.path === route.path)) {
        if (!expanded.value[item.key]) {
          expanded.value = { [item.key]: true }
        }
        return
      }
    }
  },
  { immediate: true },
)

async function navigate(path) {
  if (!path) return
  try {
    await router.push(path)
  } catch (err) {
    // route 不存在（可能是後端 menu 結構變動但 cache 還在）→ 強制重抓 menu 自我修復
    console.warn('[sidebar] route push failed, refreshing menu', err)
    permissionStore.refreshMenu(true)
  }
}

const showPasswordDialog = ref(false)

function handleLogout() {
  authStore.logout()
  router.push('/login')
}
</script>

<template>
  <aside class="sidebar" :class="{ collapsed }">
    <div class="logo">
      <span v-if="!collapsed" class="logo-text">CALITOR</span>
      <div class="collapse-btn" :title="collapsed ? '展開選單' : '收合選單'" @click="toggleSidebar">
        <el-icon :size="20">
          <DArrowLeft v-if="!collapsed" />
          <DArrowRight v-else />
        </el-icon>
      </div>
    </div>
    <nav class="menu">
      <template v-for="item in menuItems" :key="item.key">
        <!-- 無子層：獨立選單項 -->
        <el-tooltip v-if="!item.children.length" :disabled="!collapsed" :content="item.label" placement="right" :show-after="300">
          <div class="menu-item" :class="{ active: isActive(item.path) }" @click="navigate(item.path)">
            <el-icon :size="18"><component :is="item.icon" /></el-icon>
            <span v-if="!collapsed">{{ item.label }}</span>
          </div>
        </el-tooltip>

        <!-- 有子層：可收合父層 -->
        <div v-else class="menu-group">
          <el-tooltip :disabled="!collapsed" :content="item.label" placement="right" :show-after="300">
            <div :ref="(el) => setParentRef(item.key, el)" class="menu-item parent-item" @click="handleParentClick(item.key)">
              <el-icon :size="18"><component :is="item.icon" /></el-icon>
              <span v-if="!collapsed">{{ item.label }}</span>
              <el-icon v-if="!collapsed" class="collapse-arrow" :size="14">
                <ArrowDown v-if="expanded[item.key]" />
                <ArrowRight v-else />
              </el-icon>
            </div>
          </el-tooltip>
          <template v-if="!collapsed && expanded[item.key]">
            <div
              v-for="child in item.children"
              :key="child.key"
              class="menu-item child-item"
              :class="{ active: isActive(child.path) }"
              @click="navigate(child.path)"
            >
              <span>{{ child.label }}</span>
            </div>
          </template>
        </div>
      </template>
    </nav>
    <div class="sidebar-footer">
      <el-popover placement="right-end" :width="160" trigger="click">
        <template #reference>
          <div class="user-trigger">
            <el-icon :size="16"><User /></el-icon>
            <span v-if="!collapsed" class="user-label">{{ authStore.user?.name }}</span>
            <el-icon v-if="!collapsed" :size="14" class="trigger-arrow"><ArrowRight /></el-icon>
          </div>
        </template>
        <div class="popover-menu">
          <div class="popover-item" @click="showPasswordDialog = true">
            <el-icon :size="15"><Lock /></el-icon>修改密碼
          </div>
          <div class="popover-item danger" @click="handleLogout">
            <el-icon :size="15"><SwitchButton /></el-icon>登出
          </div>
        </div>
      </el-popover>
    </div>
  </aside>

  <ChangePasswordDialog v-model="showPasswordDialog" />
</template>

<style lang="scss" scoped>
.sidebar {
  width: 260px;
  min-width: 260px;
  height: 100%;
  background: #fff;
  border-right: 1px solid #e8e8e8;
  display: flex;
  flex-direction: column;
  user-select: none;
  transition:
    width 0.2s ease,
    min-width 0.2s ease;

  &.collapsed {
    width: 64px;
    min-width: 64px;

    .logo {
      padding: 0;
      justify-content: center;
    }

    .menu-item {
      justify-content: center;
      padding: 10px 0;
      gap: 0;
    }

    .user-trigger {
      justify-content: center;
      padding: 10px 0;
      gap: 0;
    }
  }
}

.logo {
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px 0 24px;
  border-bottom: 1px solid #e8e8e8;
}

.logo-text {
  font-size: 25px;
  font-weight: 700;
  color: #6366f1;
  letter-spacing: 2px;
}

.collapse-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  cursor: pointer;
  color: #6366f1;
  background: #eef0ff;
  transition: all 0.15s;
  flex-shrink: 0;

  &:hover {
    background: #6366f1;
    color: #fff;
  }
}

.menu {
  flex: 1;
  padding: 12px 0;
  overflow-y: auto;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: #d0d0d0;
    border-radius: 4px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
}

.menu-label {
  padding: 8px 24px 4px;
  font-size: 14px;
  font-weight: 600;
  color: #999;
  letter-spacing: 1px;
}

.menu-group {
  margin-bottom: 4px;
}

.parent-item {
  .collapse-arrow {
    margin-left: auto;
  }
}

.menu-item.child-item {
  padding-left: 68px;
  font-weight: 600;
}

.menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 24px;
  margin: 2px 8px;
  border-radius: 8px;
  cursor: pointer;
  color: #555;
  font-size: 18px;
  font-weight: 400;
  white-space: nowrap;
  transition: all 0.2s;

  span {
    flex: 1;
    min-width: 0;
  }

  &:hover {
    background: #f5f5f5;
    color: #333;
  }

  &.active {
    background: #6366f1;
    color: #fff;
    font-weight: 500;

    .el-icon {
      color: #fff;
    }
  }
}

.sidebar-footer {
  border-top: 1px solid #e8e8e8;
  padding: 8px;
}

.user-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  cursor: pointer;
  color: #333;
  font-size: 18px;
  transition: background 0.15s;

  &:hover {
    background: #f5f5f5;
  }
}

.user-label {
  flex: 1;
  font-weight: 400;
}

.trigger-arrow {
  color: #999;
}

.popover-menu {
  margin: -4px -8px;
}

.popover-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  font-size: 18px;
  color: #555;
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    background: #f5f5f5;
    color: #333;
  }

  &.danger {
    color: #ef4444;

    &:hover {
      background: #fef2f2;
      color: #dc2626;
    }
  }
}
</style>
