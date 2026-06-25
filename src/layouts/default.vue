<script setup>
import TheSidebar from '@/components/TheSidebar.vue'

// 日常作業類頁面不使用 KeepAlive，確保每次進入都抓到最新狀態
// （例如出貨作業完成後返回訂貨列表，交貨狀態要即時反映）
const NO_KEEP_ALIVE_PATHS = new Set([
  // 日常作業交易
  '/purchases',
  '/purchase-outstanding',
  '/stocks',
  '/orders',
  '/order-outstanding',
  '/shipments',
  '/retail-sells',
  '/barcode-print',
  // 庫存管理作業
  '/inventory',
  '/modifies',
  '/transfers',
  // 帳款管理作業
  '/receivable-query',
  '/receivable-aging',
  '/gather',
])

const route = useRoute()
const useKeepAlive = computed(() => !NO_KEEP_ALIVE_PATHS.has(route.path))
</script>

<template>
  <div class="dashboard-layout">
    <TheSidebar />
    <main class="content-area">
      <RouterView v-slot="{ Component }">
        <KeepAlive v-if="useKeepAlive">
          <component :is="Component" />
        </KeepAlive>
        <component v-else :is="Component" />
      </RouterView>
    </main>
  </div>
</template>

<style lang="scss" scoped>
.dashboard-layout {
  display: flex;
  width: 100%;
  height: 100%;
}

.content-area {
  flex: 1;
  padding: 20px;
  background: #f5f5f5;
  overflow-y: auto;
  min-width: 0;
}
</style>
