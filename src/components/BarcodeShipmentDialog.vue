<script setup>
import { ArrowLeft, UploadFilled } from '@element-plus/icons-vue'
import { today } from '@/utils/date'
import { calcCloseMonth } from '@/utils/closeMonth'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { parseBarcodeTxt } from '@/utils/parseBarcodeTxt'
import {
  groupTotalQty,
  groupTotalAmount,
  groupTaxAmount,
  groupAutoDiscountAmount,
  groupTotalWithTax,
  rowAmountNoTax,
  rowAmountTaxIncl,
  priceWithTax,
} from '@/utils/shipmentMath'
import { barcodeParse, createShipmentBatch } from '@/api/shipment'
import { useOptionsBindings } from '@/composables/useOptionsBindings'

const props = defineProps({
  show: { type: Boolean, default: false },
  customers: { type: Array, required: true },
  branchCustomers: { type: Array, required: true },
  admins: { type: Array, required: true },
  authUserId: { type: [Number, String, null], default: null },
  loadOptions: { type: Function, default: () => Promise.resolve() },
})

const emit = defineEmits(['update:show', 'created'])

const { customersBind, adminsBind } = useOptionsBindings()

// === 共用表頭 ===
function emptyBarcodeForm() {
  return {
    shipment_date: today(),
    shipment_mode: 3,
    deal_mode: 1,
    ship_store: '',
    fill_person_id: props.authUserId || null,
    close_month: calcCloseMonth(today()),
    invoice_no: '',
    client_good_id: '',
  }
}

// === 內部 state ===
const barcodeLoading = ref(false)
const barcodeStep = ref(1) // 1=上傳, 2=結果
const barcodeFormRef = ref(null)
const barcodeForm = ref(emptyBarcodeForm())
const txtFileName = ref('')
const totalEntries = ref(0)
// 多客戶分頁:[{customer_id, customer_code, customer_name, items, errors,
//             tax_mode, tax_rate, discount_percent, tax_amount, discount_amount,
//             invoice_amount, charge_amount, remark}]
const customerGroups = ref([])
const activeCustomerTab = ref('')
const globalClientErrors = ref([])
const submitting = ref(false)
const customerSwitchPopover = ref({
  visible: false,
  sourceGroup: null,
  row: null,
  mode: 'existing',
  targetCustomerId: null,
  newCustomerId: null,
})

const barcodeRules = {
  shipment_date: [{ required: true, message: '請選擇日期', trigger: 'blur' }],
  ship_store: [{ required: true, message: '請選擇出貨庫點', trigger: 'change' }],
}

// === 客戶/庫點下拉 filter ===
const {
  displayed: displayedCustomers,
  filterMethod: customerFilterMethod,
  onVisibleChange: onCustomerVisibleChange,
} = useCodeQueryFilter(() => props.customers)

const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(() => props.branchCustomers)

// === watches ===

// 入帳月份自動計算(以共用日期為主,實際出貨單建立時後端會依各客戶結帳日重算)
watch(
  () => barcodeForm.value.shipment_date,
  (date) => {
    const cm = calcCloseMonth(date)
    if (cm) barcodeForm.value.close_month = cm
  },
)

// Narrow watch:只在 (tax_mode | tax_rate | discount_percent) 變動時 重算對應 group 的稅金/折扣
// 不再 deep watch 整個 customerGroups,避免 row qty/ship_price 變動時觸發雙向回寫
// 也避免使用者手動編輯 tax_amount / discount_amount 被自動回寫覆蓋
watch(
  () => customerGroups.value.map((g) => `${g.tax_mode}|${g.tax_rate}|${g.discount_percent}`),
  (newArr, oldArr) => {
    for (let i = 0; i < newArr.length; i++) {
      if (oldArr && newArr[i] === oldArr[i]) continue
      const g = customerGroups.value[i]
      if (!g) continue
      g.tax_amount = groupTaxAmount(g)
      g.discount_amount = groupAutoDiscountAmount(g)
    }
  },
)

// dialog 開啟時 reset state + 預設出貨庫點
watch(
  () => props.show,
  async (v) => {
    if (!v) return
    barcodeForm.value = emptyBarcodeForm()
    txtFileName.value = ''
    totalEntries.value = 0
    customerGroups.value = []
    activeCustomerTab.value = ''
    globalClientErrors.value = []
    barcodeStep.value = 1
    try {
      await props.loadOptions()
      const branch01 = props.branchCustomers.find((c) => c.code === '01')
      if (branch01) barcodeForm.value.ship_store = branch01.branch_code
    } catch {}
  },
)

// === 上傳處理 ===
function handleTxtUpload(file) {
  const reader = new FileReader()
  reader.onload = async (e) => {
    const text = e.target.result
    const { byCustCode, formatErrors, totalCount } = parseBarcodeTxt(text)
    const globalErrs = [...formatErrors]

    if (byCustCode.size === 0 && globalErrs.length === 0) {
      ElMessage.error('TXT 檔無有效內容')
      return
    }

    const groupSpecs = []
    for (const [custCode, codeMap] of byCustCode.entries()) {
      const cust = props.customers.find((c) => c.code === custCode)
      const entryList = [...codeMap.values()]
      if (!cust) {
        for (const en of entryList) {
          globalErrs.push({
            line_no: en.line_no,
            raw_line: en.raw_line,
            barcode: en.barcode,
            reason: `客戶代碼 "${custCode}" 不存在`,
            level: 'error',
          })
        }
        continue
      }
      groupSpecs.push({ custCode, customer: cust, entryList })
    }

    txtFileName.value = file.name
    totalEntries.value = totalCount
    globalClientErrors.value = globalErrs

    if (groupSpecs.length === 0) {
      ElMessage.error('TXT 全部行無法解析,請檢視錯誤')
      return
    }

    barcodeLoading.value = true
    try {
      const results = await Promise.all(
        groupSpecs.map((g) =>
          barcodeParse({
            customer_id: g.customer.id,
            shipment_date: barcodeForm.value.shipment_date,
            entries: g.entryList.map((en) => ({ barcode: en.barcode, qty: en.qty })),
          })
            .then((res) => ({ spec: g, data: res.Data || {} }))
            .catch((err) => ({ spec: g, error: err })),
        ),
      )

      const failed = results.filter((r) => r.error)
      if (failed.length) {
        ElMessage.error(`${failed.length} 個客戶解析失敗`)
        barcodeLoading.value = false
        return
      }

      customerGroups.value = results.map(({ spec, data }) => {
        const byBarcode = new Map()
        for (const en of spec.entryList) byBarcode.set(en.barcode, en)
        const beErrors = (data.errors || []).map((be) => {
          const en = byBarcode.get(be.barcode)
          return {
            line_no: en?.line_no || null,
            raw_line: en?.raw_line || '',
            barcode: be.barcode,
            reason: be.reason,
            level: 'error',
          }
        })
        const group = {
          customer_id: spec.customer.id,
          customer_code: spec.customer.code,
          customer_name: spec.customer.name,
          items: (data.items || []).map((it) => ({ ...it })),
          errors: beErrors,
          overdue: data.overdue || null, // { cutoff_month, count } 或 null
          salesman_id: spec.customer.salesman_id ?? null,
          tax_mode: spec.customer.tax_mode ?? 2,
          tax_rate: spec.customer.tax_rate ?? 5,
          discount_percent: spec.customer.discount ?? 100,
          tax_amount: 0,
          discount_amount: 0,
          invoice_amount: 0,
          charge_amount: 0,
          remark: '',
        }
        // 初始 tax/discount 自動值;後續僅在 tax_mode/tax_rate/discount_percent 變動時 narrow watch 重算
        group.tax_amount = groupTaxAmount(group)
        group.discount_amount = groupAutoDiscountAmount(group)
        return group
      })

      activeCustomerTab.value = customerGroups.value[0] ? `c-${customerGroups.value[0].customer_id}` : ''
      barcodeStep.value = 2

      const totalGroupErr = customerGroups.value.reduce((s, g) => s + g.errors.length, 0)
      const totalGlobalErr = globalClientErrors.value.length
      const totalErr = totalGroupErr + totalGlobalErr
      if (totalErr) {
        ElMessage.warning(`${totalErr} 筆條碼有問題,請檢視錯誤區塊`)
      }
    } catch (err) {
      ElMessage.error(err.response?.data?.Message || '條碼解析失敗')
    } finally {
      barcodeLoading.value = false
    }
  }
  reader.readAsText(file)
  return false
}

// === 摘要 ===
// 未繳期客戶不算入「將建立的張數/件數」,送出時也會被過濾
const totalGroupCount = computed(() => customerGroups.value.filter((g) => g.items.length > 0 && !g.overdue).length)
const totalGroupQty = computed(() =>
  customerGroups.value.filter((g) => !g.overdue).reduce((s, g) => s + g.items.reduce((a, i) => a + (i.qty || 0), 0), 0),
)
const overdueGroupCount = computed(() => customerGroups.value.filter((g) => g.overdue).length)

// === 顯示輔助 ===
const bcOtherPrice = priceWithTax
const bcRowAmountNoTax = rowAmountNoTax
const bcRowAmountTaxInc = rowAmountTaxIncl

function customerTabLabel(g) {
  const base = `${g.customer_code} ${g.customer_name} (${g.items.length})`
  return g.overdue ? `⚠ ${base}` : base
}

// === 提交 ===
async function submitBarcodeForm() {
  if (submitting.value) return
  // step 1 用 v-show,form 在 step 2 也存在 → 統一走 validate
  try {
    await barcodeFormRef.value.validate()
  } catch {
    return
  }

  const validGroups = customerGroups.value.filter((g) => g.items.length > 0 && !g.overdue)
  if (!validGroups.length) {
    if (overdueGroupCount.value > 0) {
      ElMessage.warning(`${overdueGroupCount.value} 個客戶皆未繳期,無可建立的出貨單`)
    } else {
      ElMessage.warning('沒有可出貨的項目')
    }
    return
  }

  try {
    const skippedHint = overdueGroupCount.value > 0 ? ` (${overdueGroupCount.value} 個未繳期客戶將跳過)` : ''
    await ElMessageBox.confirm(`將建立 ${validGroups.length} 張出貨單${skippedHint},確定?`, '確認建立', { type: 'warning' })
  } catch {
    return
  }

  // 將每張出貨單的 items 依 (order_item_id, product_id) 合併
  const shipments = validGroups.map((g) => {
    const groupMap = new Map()
    for (const item of g.items) {
      const key = `${item.order_item_id || 0}-${item.product_id}`
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          order_item_id: item.order_item_id ? item.order_item_id : null,
          sell_price: item.sell_price,
          discount: item.discount,
          ship_price: item.ship_price,
          non_tax_price: item.non_tax_price,
          ship_cost: 0,
          supplement: item.supplement,
          sizes: [],
        })
      }
      const grp = groupMap.get(key)
      const existing = grp.sizes.find((s) => s.size_option_id === item.size_option_id)
      if (existing) existing.qty += item.qty
      else grp.sizes.push({ size_option_id: item.size_option_id, qty: item.qty })
    }
    return {
      customer_id: g.customer_id,
      salesman_id: g.salesman_id ?? null,
      ship_store: barcodeForm.value.ship_store,
      tax_mode: g.tax_mode,
      tax_rate: g.tax_rate || 0,
      remark: g.remark || '',
      discount_percent: g.discount_percent,
      tax_amount: g.tax_amount || 0,
      discount_amount: g.discount_amount || 0,
      invoice_amount: g.invoice_amount || 0,
      charge_amount: g.charge_amount || 0,
      items: [...groupMap.values()].map((it, idx) => ({ ...it, item_order: idx })),
    }
  })

  const payload = {
    shared_header: {
      ...barcodeForm.value,
      input_mode: 2,
    },
    shipments,
  }

  submitting.value = true
  try {
    const res = await createShipmentBatch(payload)
    const created = res.Data?.shipments || []
    const skipped = res.Data?.skipped || []
    let msg = `已建立 ${created.length} 張出貨單`
    if (created.length) msg += `:${created.map((s) => s.shipment_no).join(', ')}`
    if (skipped.length) {
      msg += ` (${skipped.length} 個客戶未繳期已跳過: ${skipped.map((s) => s.customer_name).join(', ')})`
    }
    ElMessage.success(msg)
    emit('update:show', false)
    emit('created', created)
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '批次建單失敗')
  } finally {
    submitting.value = false
  }
}

function goBackBarcodeStep() {
  barcodeStep.value = 1
  customerGroups.value = []
  activeCustomerTab.value = ''
  txtFileName.value = ''
  totalEntries.value = 0
  globalClientErrors.value = []
}

// === 跨客戶搬動 ===

function removeShipmentRow(g, row) {
  const idx = g.items.indexOf(row)
  if (idx >= 0) g.items.splice(idx, 1)
}

function openCustomerSwitch(g, row) {
  customerSwitchPopover.value = {
    visible: true,
    sourceGroup: g,
    row,
    mode: 'existing',
    targetCustomerId: null,
    newCustomerId: null,
  }
}

function moveRowToCustomer(sourceGroup, row, targetCustomerId) {
  if (!sourceGroup || !row || !targetCustomerId) return
  if (sourceGroup.customer_id === targetCustomerId) {
    customerSwitchPopover.value.visible = false
    return
  }
  const idx = sourceGroup.items.indexOf(row)
  if (idx >= 0) sourceGroup.items.splice(idx, 1)

  // 不同客戶 → 原訂貨單不能算到別人,清空關聯
  // order_item_id 用 null 對齊 onProductSelect / bindOrderItemOntoItem,避免 0 vs null 不一致
  // supplement 重置為 1(鋪):新客戶不繼承原客戶該型號的出貨歷史
  row.order_item_id = null
  row.order_no = ''
  row.outstanding_qty = 0
  row.status = 'ok'
  row.supplement = 1

  let target = customerGroups.value.find((x) => x.customer_id === targetCustomerId)
  if (!target) {
    const cust = props.customers.find((c) => c.id === targetCustomerId)
    if (!cust) {
      ElMessage.error('目標客戶不存在')
      return
    }
    target = {
      customer_id: cust.id,
      customer_code: cust.code,
      customer_name: cust.name,
      items: [],
      errors: [],
      salesman_id: cust.salesman_id ?? null,
      tax_mode: cust.tax_mode ?? 2,
      tax_rate: cust.tax_rate ?? 5,
      discount_percent: cust.discount ?? 100,
      tax_amount: 0,
      discount_amount: 0,
      invoice_amount: 0,
      charge_amount: 0,
      remark: '',
    }
    customerGroups.value.push(target)
  }
  target.items.push(row)
  activeCustomerTab.value = `c-${targetCustomerId}`
  customerSwitchPopover.value.visible = false
}

function confirmCustomerSwitch() {
  const p = customerSwitchPopover.value
  let targetId = null
  if (p.mode === 'existing') targetId = p.targetCustomerId
  else if (p.mode === 'new') targetId = p.newCustomerId
  if (!targetId) {
    ElMessage.warning('請選擇目標客戶')
    return
  }
  moveRowToCustomer(p.sourceGroup, p.row, targetId)
}

const switchableCustomerGroups = computed(() => {
  const src = customerSwitchPopover.value.sourceGroup
  if (!src) return []
  return customerGroups.value.filter((g) => g.customer_id !== src.customer_id)
})

// 暴露給 template / 內部用
function close() {
  emit('update:show', false)
}

// 將外部 group 計算函式 re-export 給 template 用(unplugin-auto-import 不會 hoist 它們)
const _groupTotalQty = groupTotalQty
const _groupTotalAmount = groupTotalAmount
const _groupTotalWithTax = groupTotalWithTax
</script>

<template>
  <el-dialog
    :model-value="show"
    @update:model-value="emit('update:show', $event)"
    top="1vh"
    :close-on-click-modal="false"
    class="crud-dialog barcode-dialog"
    :destroy-on-close="true"
    width="90vw"
  >
    <template #header>
      <div style="display: flex; align-items: center; gap: 16px">
        <span>條碼輸入出貨</span>
        <span v-if="txtFileName" style="color: #999; font-size: 20px">{{ txtFileName }}</span>
      </div>
    </template>

    <!-- Step 1: 上傳(用 v-show,讓 barcodeFormRef 在 step 2 也存在) -->
    <div v-show="barcodeStep === 1" v-loading="barcodeLoading" element-loading-text="解析中…">
      <el-form v-enter-next ref="barcodeFormRef" :model="barcodeForm" :rules="barcodeRules" label-width="125px" size="large">
        <div class="form-grid-3">
          <el-form-item label="出貨日期" prop="shipment_date">
            <el-input v-model="barcodeForm.shipment_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="異動代碼">
            <el-radio-group v-model="barcodeForm.shipment_mode">
              <el-radio :value="3">出貨</el-radio>
              <el-radio :value="4">退貨</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="交易方式">
            <el-radio-group v-model="barcodeForm.deal_mode">
              <el-radio :value="1">買斷</el-radio>
              <el-radio :value="2">寄賣</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="出貨庫點" prop="ship_store">
            <el-select
              v-model="barcodeForm.ship_store"
              placeholder="請選擇"
              clearable
              filterable
              :filter-method="branchFilterMethod"
              @visible-change="onBranchVisibleChange"
              v-bind="customersBind"
            >
              <el-option v-for="c in displayedBranchCustomers" :key="c.id" :label="`${c.code} ${c.name}`" :value="c.branch_code" />
            </el-select>
          </el-form-item>
          <el-form-item label="業務助理">
            <el-select v-model="barcodeForm.fill_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="入帳月份">
            <el-input v-model="barcodeForm.close_month" placeholder="YYYYMM" style="width: 140px" />
          </el-form-item>
        </div>
      </el-form>
      <el-upload
        drag
        accept=".txt,.TXT"
        :auto-upload="false"
        :show-file-list="false"
        :on-change="(file) => handleTxtUpload(file.raw)"
        style="margin-top: 16px"
      >
        <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
        <div class="el-upload__text">拖曳 TXT 檔到此處,或 <em>點擊上傳</em></div>
      </el-upload>
    </div>

    <!-- Step 2: 結果 -->
    <div v-show="barcodeStep === 2" v-loading="barcodeLoading">
      <div style="margin-bottom: 8px; display: flex; align-items: center; gap: 16px">
        <el-button link type="primary" @click="goBackBarcodeStep">
          <el-icon><ArrowLeft /></el-icon> 上一步(重新上傳)
        </el-button>
        <span class="font-600">
          將建立 <span style="color: var(--el-color-primary)">{{ totalGroupCount }}</span> 張出貨單,合計 {{ totalGroupQty }} 件
          <span v-if="totalEntries">({{ totalEntries }} 筆條碼)</span>
          <span v-if="overdueGroupCount" style="color: var(--el-color-danger); margin-left: 8px"> ({{ overdueGroupCount }} 個客戶未繳期已過濾) </span>
        </span>
      </div>

      <!-- 全域錯誤 -->
      <div v-if="globalClientErrors.length" class="mb-4">
        <el-alert type="error" :closable="false" class="mb-2">
          <template #title>{{ globalClientErrors.length }} 筆全域錯誤(無法歸到任一客戶分頁)</template>
        </el-alert>
        <el-table :data="globalClientErrors" stripe size="small" max-height="200">
          <el-table-column prop="line_no" label="行號" width="88" align="center" />
          <el-table-column prop="raw_line" label="原始內容" min-width="275" show-overflow-tooltip />
          <el-table-column prop="barcode" label="條碼" width="225" />
          <el-table-column prop="reason" label="錯誤原因" />
        </el-table>
      </div>

      <div v-if="customerGroups.length === 0" style="padding: 32px; text-align: center; color: #999">無可用資料</div>

      <el-tabs v-if="customerGroups.length" v-model="activeCustomerTab" type="card">
        <el-tab-pane v-for="g in customerGroups" :key="`c-${g.customer_id}`" :name="`c-${g.customer_id}`" :label="customerTabLabel(g)">
          <!-- 該客戶未繳期警示 -->
          <el-alert v-if="g.overdue" type="error" :closable="false" show-icon class="mb-2">
            <template #title>
              此客戶 {{ g.overdue.cutoff_month }} 月以前尚有 {{ g.overdue.count }} 筆未繳清出貨單,請先完成沖帳。
              此客戶將不會被批次建立(送出時自動過濾)。
            </template>
          </el-alert>

          <!-- 該客戶的錯誤 -->
          <div v-if="g.errors.length" class="mb-4">
            <el-alert :type="g.errors.every((e) => e.level === 'warning') ? 'warning' : 'error'" :closable="false" class="mb-2">
              <template #title>
                {{ g.errors.filter((e) => e.level !== 'warning').length }} 筆錯誤
                <span v-if="g.errors.some((e) => e.level === 'warning')"> / {{ g.errors.filter((e) => e.level === 'warning').length }} 筆警告 </span>
              </template>
            </el-alert>
            <el-table :data="g.errors" stripe size="small" max-height="200">
              <el-table-column label="級別" width="88" align="center">
                <template #default="{ row }">
                  <el-tag :type="row.level === 'warning' ? 'warning' : 'danger'" size="small">
                    {{ row.level === 'warning' ? '警告' : '錯誤' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="行號" width="88" align="center">
                <template #default="{ row }">{{ row.line_no || '—' }}</template>
              </el-table-column>
              <el-table-column prop="raw_line" label="原始內容" min-width="225" show-overflow-tooltip />
              <el-table-column prop="barcode" label="條碼" width="200" />
              <el-table-column prop="reason" label="錯誤原因" min-width="225" />
            </el-table>
          </div>

          <!-- 該客戶的業務人員 + 備註 -->
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px">
            <span style="white-space: nowrap; color: #606266">業務人員:</span>
            <el-select
              v-model="g.salesman_id"
              placeholder="請選擇"
              clearable
              filterable
              size="small"
              style="width: 200px; flex: none"
              v-bind="adminsBind"
            >
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
            <span style="white-space: nowrap; color: #606266; margin-left: 16px">備註:</span>
            <el-input v-model="g.remark" placeholder="此客戶出貨單備註" size="small" />
          </div>

          <!-- 該客戶的成功列表 -->
          <el-table :data="g.items" stripe size="small" border max-height="400">
            <el-table-column type="index" label="#" width="63" />
            <el-table-column label="訂貨單號" width="200">
              <template #default="{ row }">
                <span v-if="row.order_no">{{ row.order_no }}</span>
                <span v-else style="color: #999">—</span>
              </template>
            </el-table-column>
            <el-table-column prop="model_code" label="型號" width="175" />
            <el-table-column prop="product_name" label="品名" min-width="200" />
            <el-table-column prop="size_label" label="尺碼" width="100" align="center" />
            <el-table-column prop="qty" label="掃描數量" width="113" align="center" />
            <el-table-column label="未交量" width="100" align="center">
              <template #default="{ row }">
                <span v-if="row.order_item_id">{{ row.outstanding_qty }}</span>
                <span v-else style="color: #999">—</span>
              </template>
            </el-table-column>
            <el-table-column label="批價" width="200" align="right">
              <template #default="{ row }">
                <el-input-number v-model="row.ship_price" :min="0" :controls="false" :precision="0" :step="1" size="small" class="bc-price-input" />
                <span v-if="g.tax_rate > 0" class="bc-price-paren">({{ bcOtherPrice(row.ship_price, g.tax_mode, g.tax_rate) }})</span>
              </template>
            </el-table-column>
            <el-table-column label="金額" width="175" align="right">
              <template #default="{ row }">
                {{ bcRowAmountNoTax(row)
                }}<span v-if="g.tax_rate > 0" class="bc-price-paren">({{ bcRowAmountTaxInc(row, g.tax_mode, g.tax_rate) }})</span>
              </template>
            </el-table-column>
            <el-table-column label="狀態" width="100" align="center">
              <template #default="{ row }">
                <el-tag v-if="row.status === 'warning'" type="warning" size="small">超量</el-tag>
                <el-tag v-else type="success" size="small">OK</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="163" fixed="right" align="center">
              <template #default="{ row }">
                <el-button type="primary" link size="small" @click="openCustomerSwitch(g, row)">⚙ 切客戶</el-button>
                <el-button type="danger" link size="small" @click="removeShipmentRow(g, row)">✕</el-button>
              </template>
            </el-table-column>
          </el-table>

          <!-- 該客戶的表尾 -->
          <div class="shipment-footer mt-4">
            <div class="footer-cell">
              合計數量: <b>{{ _groupTotalQty(g) }}</b>
            </div>
            <div class="footer-cell">
              累計金額: <b>{{ _groupTotalAmount(g) }}</b>
            </div>
            <div class="footer-cell">
              <el-radio-group v-model="g.tax_mode" size="small">
                <el-radio :value="1">含稅</el-radio>
                <el-radio :value="2">應稅</el-radio>
              </el-radio-group>
            </div>
            <div class="footer-cell">
              稅金%數: <el-input-number v-model="g.tax_rate" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
            </div>
            <div class="footer-cell">
              折扣%數: <el-input-number v-model="g.discount_percent" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
            </div>
            <div class="footer-cell">稅金金額: <el-input-number v-model="g.tax_amount" :min="0" size="small" style="width: 100px" /></div>
            <div class="footer-cell">
              合計金額: <b>{{ _groupTotalWithTax(g) }}</b>
            </div>
            <div class="footer-cell"></div>
            <div class="footer-cell">折扣金額: <el-input-number v-model="g.discount_amount" :min="0" size="small" style="width: 100px" /></div>
            <div class="footer-cell">發票金額: <el-input-number v-model="g.invoice_amount" :min="0" size="small" style="width: 100px" /></div>
            <div class="footer-cell">
              沖銷金額: <b>{{ _groupTotalWithTax(g) }}</b>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 切客戶 popover -->
    <el-dialog v-model="customerSwitchPopover.visible" title="移至其他客戶分頁" width="480px" append-to-body :close-on-click-modal="true">
      <div v-if="customerSwitchPopover.row" style="margin-bottom: 12px; color: #666">
        來源客戶:
        <b>{{ customerSwitchPopover.sourceGroup?.customer_code }} {{ customerSwitchPopover.sourceGroup?.customer_name }}</b>
        <div style="margin-top: 4px">
          型號 <b>{{ customerSwitchPopover.row.model_code }}</b> / 尺碼 <b>{{ customerSwitchPopover.row.size_label }}</b> / 數量
          <b>{{ customerSwitchPopover.row.qty }}</b>
        </div>
        <div v-if="customerSwitchPopover.row.order_no" style="margin-top: 4px; color: #f56c6c; font-size: 19px">
          ⚠ 搬到不同客戶後,原訂貨單 {{ customerSwitchPopover.row.order_no }} 的關聯會清除,變成自由出貨列。
        </div>
      </div>
      <el-radio-group v-model="customerSwitchPopover.mode" style="margin-bottom: 12px">
        <el-radio value="existing">移至既有分頁</el-radio>
        <el-radio value="new">+新增客戶分頁</el-radio>
      </el-radio-group>
      <el-select
        v-if="customerSwitchPopover.mode === 'existing'"
        v-model="customerSwitchPopover.targetCustomerId"
        placeholder="選擇目標客戶分頁"
        filterable
        style="width: 100%"
      >
        <el-option
          v-for="g in switchableCustomerGroups"
          :key="g.customer_id"
          :label="`${g.customer_code} ${g.customer_name} (${g.items.length} 筆)`"
          :value="g.customer_id"
        />
      </el-select>
      <el-select
        v-else
        v-model="customerSwitchPopover.newCustomerId"
        placeholder="選擇新客戶(不在既有分頁中)"
        filterable
        :filter-method="customerFilterMethod"
        @visible-change="onCustomerVisibleChange"
        style="width: 100%"
        v-bind="customersBind"
      >
        <el-option
          v-for="c in displayedCustomers.filter((c) => !customerGroups.some((g) => g.customer_id === c.id))"
          :key="c.id"
          :label="`${c.code} ${c.name}`"
          :value="c.id"
        />
      </el-select>
      <template #footer>
        <el-button @click="customerSwitchPopover.visible = false">取消</el-button>
        <el-button type="primary" @click="confirmCustomerSwitch">確認搬動</el-button>
      </template>
    </el-dialog>

    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button v-if="barcodeStep === 2 && totalGroupCount > 0" type="primary" :loading="submitting" @click="submitBarcodeForm">
        確認建立 {{ totalGroupCount }} 張出貨單
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.shipment-footer {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  gap: 0;
  border: 1px solid #dcdfe6;
  font-size: 20px;
  margin-top: 8px;
}
.footer-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border: 1px solid #ebeef5;
  white-space: nowrap;
  min-height: 32px;
}
.bc-price-input {
  width: 100px;
}
.bc-price-input :deep(.el-input__wrapper) {
  padding: 0 6px;
}
.bc-price-input :deep(.el-input__inner) {
  font-size: 19px;
  text-align: right;
  height: 28px;
  line-height: 28px;
}
.bc-price-paren {
  color: #909399;
  font-size: 19px;
  margin-left: 2px;
}
</style>

<style>
/* el-dialog class 覆寫(不能 scoped) */
.barcode-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
}
</style>
