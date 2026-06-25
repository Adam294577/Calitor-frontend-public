<script setup>
// 進貨成本試算 dialog:固定公式 = 金額 × rate + extra,rate/extra 預設帶當前 currency 的設定值,
// 使用者可一次性微調(不影響 currency master 的預設值)。

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  price: { type: Number, default: 0 },
  currency: { type: Object, default: null }, // { code, name, exchange_rate, extra }
})

const emit = defineEmits(['update:modelValue', 'confirm'])

const inputPrice = ref(0)
const rate = ref(1)
const extra = ref(0)
const remark = ref('')

function toFiniteNumber(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const calcResult = computed(() => {
  const p = toFiniteNumber(inputPrice.value)
  const r = toFiniteNumber(rate.value) || 1
  const e = toFiniteNumber(extra.value)
  return Math.round(p * r + e)
})

const calcExpression = computed(() => {
  const p = toFiniteNumber(inputPrice.value)
  const r = toFiniteNumber(rate.value) || 1
  const e = toFiniteNumber(extra.value)
  return `${p} × ${r} + ${e}`
})

const currencyLabel = computed(() => {
  if (!props.currency) return '未指定幣別'
  const c = props.currency
  return `${c.code}${c.name ? ' - ' + c.name : ''}`
})

// dialog 打開時:從 props 初始化 price 與當前 currency 預設 rate/extra
watch(
  () => props.modelValue,
  (val) => {
    if (!val) return
    inputPrice.value = props.price || 0
    rate.value = toFiniteNumber(props.currency?.exchange_rate) || 1
    extra.value = toFiniteNumber(props.currency?.extra) || 0
    remark.value = ''
  },
)

function onConfirm() {
  emit('confirm', { result: calcResult.value, remark: remark.value, expression: calcExpression.value })
  emit('update:modelValue', false)
}

function onClose() {
  emit('update:modelValue', false)
}
</script>

<template>
  <el-dialog :model-value="modelValue" title="成本轉換計算" width="480px" :close-on-click-modal="false" @update:model-value="onClose">
    <el-form label-width="80px" size="default">
      <el-form-item label="幣別">
        <span class="currency-label">{{ currencyLabel }}</span>
      </el-form-item>

      <el-form-item label="金額">
        <el-input-number v-model="inputPrice" :min="0" :precision="2" :controls="false" style="width: 100%" />
      </el-form-item>

      <el-form-item label="匯率 (rate)">
        <el-input-number v-model="rate" :min="0" :precision="4" :controls="false" style="width: 100%" />
      </el-form-item>

      <el-form-item label="額外費用 (extra)">
        <el-input-number v-model="extra" :min="0" :precision="2" :controls="false" style="width: 100%" />
      </el-form-item>

      <el-form-item label="備註">
        <el-input v-model="remark" placeholder="備註說明" />
      </el-form-item>

      <el-divider />

      <div class="calc-preview">
        <div class="calc-row">
          <span class="calc-label">計算公式:</span>
          <span class="calc-expr">{{ calcExpression }}</span>
        </div>
        <div class="calc-row calc-result-row">
          <span class="calc-label">計算結果:</span>
          <span class="calc-result">{{ calcResult }}</span>
        </div>
      </div>
    </el-form>

    <template #footer>
      <el-button @click="onClose">取消</el-button>
      <el-button type="primary" @click="onConfirm">套用</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.calc-preview {
  padding: 0 10px;
}
.calc-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 14px;
}
.calc-label {
  font-weight: 600;
  white-space: nowrap;
  min-width: 70px;
}
.calc-expr {
  color: #606266;
  font-family: monospace;
  word-break: break-all;
}
.calc-result-row {
  font-size: 18px;
}
.calc-result {
  color: #409eff;
  font-weight: 700;
  font-size: 22px;
}
.currency-label {
  font-size: 14px;
  color: #303133;
  font-weight: 600;
}
</style>
