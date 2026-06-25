<script setup>
// PrintPage 不再需要，列印區域改用 Teleport + .print-area 直接掛在 body
// 保留此元件以備未來使用
</script>

<template>
  <slot />
</template>

<style>
/* 螢幕上隱藏列印區域 */
.print-area {
  display: none;
}

@media print {
  @page {
    size: A4;
    margin: 0;
  }

  /* 隱藏 Vue app，只顯示列印區域 */
  #app {
    display: none !important;
  }

  .print-area {
    display: block !important;
  }

  /* 分頁：和 print.html 一樣的做法 */
  .print-page-block {
    page-break-after: always;
    padding: 10mm;
  }
  .print-page-block:last-child {
    page-break-after: avoid;
  }
}
</style>
