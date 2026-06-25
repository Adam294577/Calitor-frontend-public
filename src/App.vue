<script setup>
import zhTw from 'element-plus/es/locale/lang/zh-tw'
import { menuMeta } from '@/router/menu'
import { usePermissionStore } from '@/stores/usePermissionStore'

const route = useRoute()
const permissionStore = usePermissionStore()
const DEFAULT_TITLE = '佳立特後台管理系統'

watchEffect(() => {
  // menuTree 還沒到位先不動 title，避免重啟 SPA 期間 title 從預設值閃過
  if (!permissionStore.menuTree.length) return
  const map = new Map()
  for (const node of permissionStore.menuTree) {
    const meta = menuMeta[node.key]
    if (meta?.path) map.set(meta.path, node.name)
    for (const child of node.children || []) {
      const childMeta = menuMeta[child.key]
      if (childMeta?.path) map.set(childMeta.path, child.name)
    }
  }
  document.title = map.get(route.path) || DEFAULT_TITLE
})
</script>

<template>
  <el-config-provider :locale="zhTw">
    <RouterView />
  </el-config-provider>
</template>

<style lang="scss" scoped></style>
