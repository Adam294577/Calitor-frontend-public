<script setup>
defineProps({
  companyName: { type: String, default: '佳立特有限公司' },
  documentType: { type: String, required: true },
})
</script>

<template>
  <div class="print-title">
    <div class="company-name">{{ companyName }}</div>
    <div class="document-type">{{ documentType }}</div>
  </div>
</template>

<style scoped>
.print-title {
  text-align: center;
  margin-bottom: 8px;
}

.company-name {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 2px;
}

.document-type {
  font-size: 15px;
  font-weight: 600;
  margin-top: 2px;
}
</style>
