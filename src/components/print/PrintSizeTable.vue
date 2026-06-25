<script setup>
const props = defineProps({
  sizeGroups: { type: Array, required: true },
  maxSizeCols: { type: Number, required: true },
  items: { type: Array, required: true },
  totalQty: { type: Number, default: null },
  totalAmount: { type: [Number, String], default: null },
})

const hasMultiGroups = computed(() => props.sizeGroups.length > 1)
const totalCols = computed(() => (hasMultiGroups.value ? 3 : 2) + props.maxSizeCols + 4)
</script>

<template>
  <table class="print-size-table">
    <thead>
      <tr v-for="(sg, gi) in sizeGroups.slice(0, -1)" :key="'sg-' + gi" class="size-header-row">
        <template v-if="gi === 0">
          <th class="col-model" :rowspan="sizeGroups.length - 1">&nbsp;</th>
          <th v-if="hasMultiGroups" class="col-color" :rowspan="sizeGroups.length - 1">&nbsp;</th>
        </template>
        <th class="col-sg">{{ sg.code }}</th>
        <th v-for="si in maxSizeCols" :key="si" class="col-size">{{ sg.labels[si - 1] || '' }}</th>
        <template v-if="gi === 0">
          <th class="col-num" :rowspan="sizeGroups.length - 1">&nbsp;</th>
          <th class="col-num" :rowspan="sizeGroups.length - 1">&nbsp;</th>
          <th class="col-num" :rowspan="sizeGroups.length - 1">&nbsp;</th>
          <th class="col-num" :rowspan="sizeGroups.length - 1">&nbsp;</th>
        </template>
      </tr>
      <tr class="size-header-row main-header">
        <th class="col-model">型號</th>
        <th v-if="hasMultiGroups" class="col-color">顏色</th>
        <th class="col-sg">{{ sizeGroups[sizeGroups.length - 1]?.code || '' }}</th>
        <th v-for="si in maxSizeCols" :key="si" class="col-size">{{ sizeGroups[sizeGroups.length - 1]?.labels[si - 1] || '' }}</th>
        <th class="col-num">數量</th>
        <th class="col-num">售價</th>
        <th class="col-num">單價</th>
        <th class="col-num">合計</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="(item, idx) in items" :key="idx">
        <td class="col-model">{{ item.modelCode }}</td>
        <td v-if="hasMultiGroups" class="col-color">{{ item.colorName }}</td>
        <td class="col-sg">{{ item.sizeGroupCode }}</td>
        <td v-for="si in maxSizeCols" :key="si" class="col-size">{{ item.sizeQties[si - 1] || '' }}</td>
        <td class="col-num">{{ item.qty }}</td>
        <td class="col-num">{{ item.sellPrice }}</td>
        <td class="col-num">{{ item.unitPrice }}</td>
        <td class="col-num">{{ item.amount }}</td>
      </tr>
    </tbody>
  </table>
  <!-- 合計：只在有值時顯示（最後一頁） -->
  <div v-if="totalQty != null" class="print-summary-line">
    <span
      >合計數量: <b>{{ totalQty }}</b></span
    >
    <span
      >合計金額: <b>{{ totalAmount }}</b></span
    >
  </div>
</template>

<style scoped>
.print-size-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
  margin-top: 4px;
}

thead {
  display: table-header-group;
}

th,
td {
  border: 1px solid #333;
  padding: 1px 3px;
  text-align: center;
  line-height: 1.4;
}

th {
  background: #f0f0f0;
  font-weight: 600;
  font-size: 10px;
  white-space: nowrap;
}

.col-model {
  text-align: left;
  min-width: 76px;
  white-space: nowrap;
}
.col-color {
  min-width: 36px;
  white-space: nowrap;
  font-size: 10px;
}
.col-sg {
  width: 22px;
  min-width: 22px;
}
.col-size {
  width: 22px;
  min-width: 22px;
  font-size: 10px;
}
.col-num {
  text-align: right;
  white-space: nowrap;
  min-width: 42px;
  padding: 1px 4px;
}

tbody tr {
  page-break-inside: avoid;
}

.print-summary-line {
  display: flex;
  justify-content: center;
  gap: 40px;
  font-size: 12px;
  padding: 6px 0;
  border-top: 1px solid #333;
  margin-top: -1px;
}
</style>
