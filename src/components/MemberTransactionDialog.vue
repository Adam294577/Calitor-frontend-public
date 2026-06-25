<script setup>
import axios from 'axios'
import { getMemberTransactions } from '@/api/member'
import { today } from '@/utils/date'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  memberId: { type: Number, default: null },
  memberCode: { type: String, default: '' },
  memberName: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const dateFrom = ref('')
const dateTo = ref(today())
const loading = ref(false)
const items = ref([])
const total = ref(0)

async function fetchTransactions() {
  if (!props.memberId) return
  loading.value = true
  try {
    const params = { page_size: 9999 }
    if (dateFrom.value) params.date_from = dateFrom.value
    if (dateTo.value) params.date_to = dateTo.value
    const res = await getMemberTransactions(props.memberId, params)
    items.value = res.Data || []
    total.value = res.Total || 0
  } catch (err) {
    if (axios.isCancel(err)) return
    ElMessage.error('載入交易紀錄失敗')
    items.value = []
  } finally {
    loading.value = false
  }
}

watch(
  () => props.modelValue,
  (val) => {
    if (val && props.memberId) {
      dateFrom.value = ''
      dateTo.value = today()
      fetchTransactions()
    }
  },
)

function getSummaries({ columns, data }) {
  const sums = []
  columns.forEach((col, index) => {
    if (index === 0) {
      sums[index] = '合計'
      return
    }
    if (col.property === 'total_qty') {
      sums[index] = data.reduce((s, row) => s + (row.total_qty || 0), 0)
    } else if (col.property === 'total_amount') {
      sums[index] = data.reduce((s, row) => s + (row.total_amount || 0), 0)
    } else {
      sums[index] = ''
    }
  })
  return sums
}
</script>

<template>
  <el-dialog v-model="visible" :title="`${memberCode} ${memberName} - 歷史交易資料`" width="1100px" top="5vh" :close-on-click-modal="false">
    <div class="mb-4 flex items-center gap-3">
      <span>消費日期</span>
      <el-input v-model="dateFrom" placeholder="YYYYMMDD" style="width: 140px" clearable />
      <span>~</span>
      <el-input v-model="dateTo" placeholder="YYYYMMDD" style="width: 140px" clearable />
      <el-button type="primary" @click="fetchTransactions">查詢</el-button>
    </div>

    <el-table v-loading="loading" :data="items" stripe show-summary :summary-method="getSummaries" max-height="500">
      <el-table-column label="銷售日期" width="100">
        <template #default="{ row }">{{ row.retail_sell?.sell_date || '-' }}</template>
      </el-table-column>
      <el-table-column label="商品型號" width="140">
        <template #default="{ row }">{{ row.product?.model_code || '-' }}</template>
      </el-table-column>
      <el-table-column label="段碼" width="80" align="center">
        <template #default="{ row }">{{ row.size_group?.code || '-' }}</template>
      </el-table-column>
      <el-table-column label="尺碼" min-width="140">
        <template #default="{ row }">
          <template v-for="(s, i) in row.sizes || []" :key="s.id"> {{ s.size_option?.label }}{{ i < row.sizes.length - 1 ? ', ' : '' }} </template>
        </template>
      </el-table-column>
      <el-table-column prop="discount" label="折數" width="70" align="right" />
      <el-table-column prop="sell_price" label="單價" width="80" align="right" />
      <el-table-column prop="total_qty" label="數量" width="70" align="right" />
      <el-table-column prop="total_amount" label="金額" width="90" align="right" />
    </el-table>
  </el-dialog>
</template>
