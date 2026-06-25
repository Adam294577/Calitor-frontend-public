<script setup>
defineProps({
  fields: { type: Array, required: true },
  columns: { type: Number, default: 4 },
})
</script>

<template>
  <div class="print-header-grid" :style="{ gridTemplateColumns: `repeat(${columns}, 1fr)` }">
    <div
      v-for="(field, idx) in fields"
      :key="idx"
      class="header-cell"
      :style="{ ...(field.span ? { gridColumn: `span ${field.span}` } : {}), ...(field.align === 'right' ? { justifyContent: 'flex-end' } : {}) }"
    >
      <template v-if="field.label">
        <span class="cell-label">{{ field.label }}:</span>
        <span class="cell-value">{{ field.value }}</span>
      </template>
      <span v-else-if="field.value" class="cell-value">{{ field.value }}</span>
    </div>
  </div>
</template>

<style scoped>
.print-header-grid {
  display: grid;
  font-size: 11px;
  margin-bottom: 4px;
  border-bottom: 1px solid #333;
  padding-bottom: 2px;
}

.header-cell {
  display: flex;
  align-items: baseline;
  gap: 2px;
  padding: 1px 4px;
  white-space: nowrap;
  overflow: hidden;
}

.cell-label {
  color: #333;
  flex-shrink: 0;
}

.cell-value {
  font-weight: 600;
}
</style>
