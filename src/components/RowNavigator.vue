<script setup>
defineProps({
  hasPrev: { type: Boolean, default: false },
  hasNext: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  modelValue: { type: Boolean, default: true },
  showKeepOpen: { type: Boolean, default: true },
})

defineEmits(['prev', 'next', 'update:modelValue'])
</script>

<template>
  <div class="row-navigator">
    <el-button :disabled="!hasPrev || loading" :loading="loading" @click="$emit('prev')">
      <el-icon v-if="!loading" class="mr-1"><ArrowLeft /></el-icon>
      上筆
    </el-button>
    <el-button :disabled="!hasNext || loading" :loading="loading" @click="$emit('next')">
      下筆
      <el-icon v-if="!loading" class="ml-1"><ArrowRight /></el-icon>
    </el-button>
    <el-checkbox v-if="showKeepOpen" :model-value="modelValue" class="keep-open-checkbox" @update:model-value="$emit('update:modelValue', $event)"
      >儲存後不關閉</el-checkbox
    >
  </div>
</template>

<style scoped>
.row-navigator {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.keep-open-checkbox {
  margin-left: 8px;
}
</style>
