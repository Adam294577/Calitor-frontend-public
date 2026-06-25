<script setup>
import { ArrowLeft, UploadFilled } from '@element-plus/icons-vue'
import { today } from '@/utils/date'
import { calcCloseMonth } from '@/utils/closeMonth'
import { applyCurrencyCost } from '@/utils/costFormula'
import { parseBarcodeTxt } from '@/utils/parseBarcodeTxt'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { stockBarcodeParse, createStockBatch, getVendorRecentPurchasePrice } from '@/api/stock'
import { useOptionsBindings } from '@/composables/useOptionsBindings'

const props = defineProps({
  show: { type: Boolean, default: false },
  customers: { type: Array, required: true }, // 含 branch_code 的庫點客戶
  vendors: { type: Array, required: true },
  admins: { type: Array, required: true },
  currencies: { type: Array, default: () => [] },
  authUserId: { type: [Number, String, null], default: null },
  loadOptions: { type: Function, default: () => Promise.resolve() },
})

const emit = defineEmits(['update:show', 'created'])

const { adminsBind } = useOptionsBindings()

// === 內部 state ===
const showProxy = computed({
  get: () => props.show,
  set: (v) => emit('update:show', v),
})
useDialogBodyLock(showProxy)

const barcodeLoading = ref(false)
const barcodeStep = ref(1)
const barcodeSubmitting = ref(false)

// 條碼進貨預設含稅(tax_mode=1):進貨走外幣公式轉台幣後就是含稅 TWD,
// 不應再額外加 5% 應稅,跟鍵盤輸入進貨單預設值一致。
function emptyBarcodeForm() {
  return {
    stock_date: today(),
    stock_mode: 1,
    deal_mode: 1,
    fill_person_id: props.authUserId || null,
    close_month: calcCloseMonth(today()),
    remark: '',
    tax_mode: 1,
    tax_rate: 5,
    discount_percent: 100,
  }
}

const barcodeForm = ref(emptyBarcodeForm())
const txtFileName = ref('')
const totalEntries = ref(0)
// 多客戶巢狀:外層客戶,內層廠商
// {customer_id, customer_code, customer_name, branch_code,
//  vendor_groups: [...], no_vendor_items: [...],
//  product_vendor_map: {}, active_vendor_tab: ''}
const customerGroups = ref([])
const activeCustomerTab = ref('')
const parseErrors = ref([])
const switchPopover = ref({ visible: false, customerGroup: null, row: null })

// === watches ===
watch(
  () => barcodeForm.value.stock_date,
  (date) => {
    if (!date) return
    const cm = calcCloseMonth(date)
    if (cm) barcodeForm.value.close_month = cm
  },
)

watch(
  () => props.show,
  async (v) => {
    if (!v) return
    barcodeForm.value = emptyBarcodeForm()
    txtFileName.value = ''
    totalEntries.value = 0
    customerGroups.value = []
    activeCustomerTab.value = ''
    parseErrors.value = []
    barcodeStep.value = 1
    try {
      await props.loadOptions()
    } catch {}
  },
)

// === 成本公式 / TWD 換算 ===
function findCurrencyByCode(code) {
  if (!code) return null
  return props.currencies.find((c) => c.code === code) || null
}
function toTWD(price, currencyCode) {
  // 公式:成本 = 原幣價 × currency.exchange_rate + currency.extra
  // 預設 RMB(舊行為)。本國幣 TWD rate=1/extra=0 時自然不變。
  const code = currencyCode || 'RMB'
  const currency = findCurrencyByCode(code)
  if (!currency) return Math.round(price || 0)
  return applyCurrencyCost(currency, price || 0)
}
function convertItemPriceToTWD(item) {
  item.purchase_price_twd = toTWD(item.purchase_price, item.currency_code)
}

// === TXT 上傳處理 ===
function handleTxtUpload(file) {
  const reader = new FileReader()
  reader.onload = async (e) => {
    try {
      const text = e.target.result
      const { byCustCode, formatErrors, totalCount } = parseBarcodeTxt(text)
      const localErrs = [...formatErrors]

      const groupSpecs = []
      for (const [custCode, codeMap] of byCustCode.entries()) {
        const cust = props.customers.find((c) => c.code === custCode && c.branch_code)
        const entryList = [...codeMap.values()]
        if (!cust) {
          for (const en of entryList) {
            localErrs.push({
              line_no: en.line_no,
              raw_line: en.raw_line,
              barcode: en.barcode,
              reason: `庫點代碼 "${custCode}" 不存在或未設 branch_code`,
              level: 'error',
            })
          }
          continue
        }
        groupSpecs.push({ custCode, customer: cust, entryList })
      }

      if (groupSpecs.length === 0) {
        parseErrors.value = localErrs
        if (localErrs.length) {
          barcodeStep.value = 2
          ElMessage.error('TXT 檔無有效資料,請檢視錯誤區塊')
        } else {
          ElMessage.error('TXT 檔無有效內容')
        }
        return
      }

      txtFileName.value = file.name
      totalEntries.value = totalCount
      barcodeLoading.value = true
      try {
        const results = await Promise.all(
          groupSpecs.map((g) =>
            stockBarcodeParse({
              customer_id: g.customer.id,
              entries: g.entryList.map((en) => ({ barcode: en.barcode, qty: en.qty })),
            })
              .then((res) => ({ spec: g, data: res.Data || {} }))
              .catch((err) => ({ spec: g, error: err })),
          ),
        )

        const failed = results.filter((r) => r.error)
        if (failed.length) {
          ElMessage.error(`${failed.length} 個庫點解析失敗`)
          barcodeLoading.value = false
          return
        }

        customerGroups.value = results.map(({ spec, data }) => {
          const vGroups = (data.vendor_groups || []).map((g) => ({
            ...g,
            items: (g.items || []).map((it) => {
              convertItemPriceToTWD(it)
              return { ...it, _tabKey: `v-${g.vendor_id}` }
            }),
          }))
          const noVItems = (data.no_vendor_items || []).map((it) => {
            // 對齊 SizeQtyTable.vue type='stock' 的「進貨一律套公式」行為:
            // 沒對應採購單時 currency_code 通常為空,toTWD 內部會 fallback 到 RMB 預設
            convertItemPriceToTWD(it)
            return { ...it, _tabKey: 'no_vendor' }
          })
          const rawVendorMap = data.product_vendors || {}
          const pvMap = Object.fromEntries(Object.entries(rawVendorMap).map(([k, v]) => [Number(k), v]))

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

          let activeVendor = ''
          if (vGroups.length) activeVendor = `v-${vGroups[0].vendor_id}`
          else if (noVItems.length) activeVendor = 'no_vendor'

          return {
            customer_id: spec.customer.id,
            customer_code: spec.customer.code,
            customer_name: spec.customer.name,
            branch_code: spec.customer.branch_code,
            vendor_groups: vGroups,
            no_vendor_items: noVItems,
            product_vendor_map: pvMap,
            active_vendor_tab: activeVendor,
            errors: beErrors,
          }
        })

        parseErrors.value = localErrs
        activeCustomerTab.value = customerGroups.value[0] ? `cust-${customerGroups.value[0].customer_id}` : ''
        barcodeStep.value = 2

        const beErr = customerGroups.value.reduce((s, g) => s + g.errors.length, 0)
        const allErrCount = parseErrors.value.filter((e) => e.level !== 'warning').length + beErr
        const warnCount = parseErrors.value.filter((e) => e.level === 'warning').length
        if (allErrCount || warnCount) {
          ElMessage.warning(`錯誤 ${allErrCount} 筆 / 警告 ${warnCount} 筆,請檢視錯誤區塊`)
        }
      } catch (err) {
        ElMessage.error(err.response?.data?.Message || '條碼解析失敗')
      } finally {
        barcodeLoading.value = false
      }
    } catch (err) {
      ElMessage.error('TXT 檔解析失敗:檔案格式異常')
      console.error(err)
    }
  }
  reader.onerror = () => {
    ElMessage.error('TXT 檔讀取失敗')
  }
  reader.readAsText(file)
  return false
}

// === computed: 當前 active customer / vendor / 摘要 ===
const currentCustomerGroup = computed(() => {
  if (!activeCustomerTab.value) return null
  return customerGroups.value.find((g) => `cust-${g.customer_id}` === activeCustomerTab.value) || null
})

const currentTabItems = computed(() => {
  const cg = currentCustomerGroup.value
  if (!cg) return []
  if (cg.active_vendor_tab === 'no_vendor') return cg.no_vendor_items
  const vg = cg.vendor_groups.find((x) => `v-${x.vendor_id}` === cg.active_vendor_tab)
  return vg?.items || []
})

const vendorGroupCount = computed(() => {
  let n = 0
  for (const cg of customerGroups.value) {
    for (const vg of cg.vendor_groups) if (vg.items.length > 0) n++
  }
  return n
})

const bcTotalQty = computed(() => {
  let sum = 0
  for (const cg of customerGroups.value) {
    for (const vg of cg.vendor_groups) for (const it of vg.items) sum += it.qty || 0
  }
  return sum
})

const bcTotalAmount = computed(() => {
  let sum = 0
  for (const cg of customerGroups.value) {
    for (const vg of cg.vendor_groups) for (const it of vg.items) sum += (it.qty || 0) * (it.purchase_price_twd || 0)
  }
  return Math.round(sum)
})

const totalNoVendorCount = computed(() => {
  let n = 0
  for (const cg of customerGroups.value) n += cg.no_vendor_items.length
  return n
})

const canSubmitBarcode = computed(() => totalNoVendorCount.value === 0 && vendorGroupCount.value > 0)

// === 廠商切換 ===
function openVendorSwitch(cg, row) {
  switchPopover.value = { visible: true, customerGroup: cg, row }
}

const allowedVendorsForCurrent = computed(() => {
  const { customerGroup, row } = switchPopover.value
  if (!row || !customerGroup) return []
  const ids = customerGroup.product_vendor_map[row.product_id] || []
  if (!ids.length) return props.vendors
  const set = new Set(ids)
  return props.vendors.filter((v) => set.has(v.id))
})

// 一鍵帶入該型號主要廠商
async function assignNoVendorByMainVendor(cg) {
  if (!cg) return
  const rows = [...cg.no_vendor_items]
  let assigned = 0
  let skipped = 0
  for (const row of rows) {
    const ids = cg.product_vendor_map[row.product_id] || []
    if (!ids.length) {
      skipped++
      continue
    }
    await switchRowVendor(cg, row, ids[0])
    assigned++
  }
  if (assigned) ElMessage.success(`已帶入 ${assigned} 筆主要廠商`)
  if (skipped) ElMessage.warning(`${skipped} 筆型號未掛任何廠商,需手動指派`)
}

function candidateVendorsFor(cg, row) {
  const set = new Set()
  const list = []
  for (const g of cg.vendor_groups) {
    for (const it of g.items) {
      if (it.product_id === row.product_id && it.size_option_id === row.size_option_id) {
        if (!set.has(g.vendor_id)) {
          set.add(g.vendor_id)
          list.push({ vendor_id: g.vendor_id, vendor_code: g.vendor_code, vendor_name: g.vendor_name, is_candidate: true })
        }
      }
    }
  }
  return list
}

async function switchRowVendor(cg, row, targetVendorId) {
  if (!row || !cg) return
  const candVendorIds = new Set(candidateVendorsFor(cg, row).map((v) => v.vendor_id))
  const isCandidate = candVendorIds.has(targetVendorId)
  const v = props.vendors.find((x) => x.id === targetVendorId)
  if (!v) return

  if (isCandidate) {
    const g = cg.vendor_groups.find((x) => x.vendor_id === targetVendorId)
    const firstCand = g?.items.find((it) => it.product_id === row.product_id && it.size_option_id === row.size_option_id)
    if (firstCand) {
      row.purchase_item_id = firstCand.purchase_item_id
      row.purchase_id = firstCand.purchase_id
      row.purchase_no = firstCand.purchase_no
      row.purchase_date = firstCand.purchase_date
      row.currency_code = firstCand.currency_code
      row.outstanding_qty = firstCand.outstanding_qty
      row.advice_price = firstCand.advice_price
      row.discount = firstCand.discount
      row.purchase_price = firstCand.purchase_price
      row.non_tax_price = firstCand.non_tax_price
      row.supplement = firstCand.supplement
      row.status = row.qty > (firstCand.outstanding_qty || 0) ? 'warning' : 'ok'
      convertItemPriceToTWD(row)
    }
  } else {
    row.purchase_item_id = null
    row.purchase_id = null
    row.purchase_no = ''
    row.purchase_date = ''
    row.outstanding_qty = null
    row.status = 'ok'
    try {
      const res = await getVendorRecentPurchasePrice(targetVendorId, { product_id: row.product_id, size_option_id: row.size_option_id })
      const d = res.Data || {}
      row.purchase_price = d.purchase_price || 0
      row.currency_code = d.currency_code || ''
      row._source = d.source || 'empty'
      row._hint = d.hint || ''
    } catch {
      row.purchase_price = 0
      row.currency_code = ''
      row._source = 'empty'
    }
    convertItemPriceToTWD(row)
  }

  moveRowToVendor(cg, row, targetVendorId, v)
  switchPopover.value.visible = false
}

function moveRowToVendor(cg, row, targetVendorId, vendor) {
  const oldKey = row._tabKey
  if (oldKey === 'no_vendor') {
    const idx = cg.no_vendor_items.indexOf(row)
    if (idx >= 0) cg.no_vendor_items.splice(idx, 1)
  } else {
    const oldG = cg.vendor_groups.find((x) => `v-${x.vendor_id}` === oldKey)
    if (oldG) {
      const idx = oldG.items.indexOf(row)
      if (idx >= 0) oldG.items.splice(idx, 1)
    }
    const emptyIdx = cg.vendor_groups.findIndex((x) => x.items.length === 0 && `v-${x.vendor_id}` !== cg.active_vendor_tab)
    if (emptyIdx >= 0) cg.vendor_groups.splice(emptyIdx, 1)
  }

  let target = cg.vendor_groups.find((x) => x.vendor_id === targetVendorId)
  if (!target) {
    target = {
      vendor_id: targetVendorId,
      vendor_code: vendor.code,
      vendor_name: vendor.short_name || vendor.name,
      earliest_purchase_date: row.purchase_date || '99999999',
      items: [],
    }
    cg.vendor_groups.push(target)
  }
  row._tabKey = `v-${targetVendorId}`
  target.items.push(row)
  cg.active_vendor_tab = `v-${targetVendorId}`
}

function moveRowToNoVendor(cg, row) {
  const oldKey = row._tabKey
  if (oldKey && oldKey !== 'no_vendor') {
    const oldG = cg.vendor_groups.find((x) => `v-${x.vendor_id}` === oldKey)
    if (oldG) {
      const idx = oldG.items.indexOf(row)
      if (idx >= 0) oldG.items.splice(idx, 1)
    }
  }
  row.purchase_item_id = null
  row.purchase_id = null
  row.purchase_no = ''
  row.purchase_date = ''
  row.currency_code = ''
  row.outstanding_qty = null
  row.status = 'ok'
  row.purchase_price = 0
  row.purchase_price_twd = 0
  row._tabKey = 'no_vendor'
  cg.no_vendor_items.push(row)

  const emptyIdx = cg.vendor_groups.findIndex((x) => x.items.length === 0)
  if (emptyIdx >= 0) cg.vendor_groups.splice(emptyIdx, 1)
  switchPopover.value.visible = false
}

function removeFromNoVendor(cg, row) {
  const idx = cg.no_vendor_items.indexOf(row)
  if (idx >= 0) cg.no_vendor_items.splice(idx, 1)
}

function activeVendorGroupOf(cg) {
  if (!cg || cg.active_vendor_tab === 'no_vendor') return null
  return cg.vendor_groups.find((x) => `v-${x.vendor_id}` === cg.active_vendor_tab) || null
}

// === per-vendor footer 計算(用 barcodeForm 的 tax_mode/tax_rate/discount_percent) ===
function bcVendorTotalQty(vg) {
  if (!vg) return 0
  return vg.items.reduce((s, i) => s + (i.qty || 0), 0)
}
function bcVendorTotalAmount(vg) {
  if (!vg) return 0
  return Math.round(vg.items.reduce((s, i) => s + (i.qty || 0) * (i.purchase_price_twd || 0), 0))
}
function bcVendorTaxAmount(vg) {
  if (!vg) return 0
  if (barcodeForm.value.tax_mode === 1) return 0
  return Math.round((bcVendorTotalAmount(vg) * (barcodeForm.value.tax_rate || 0)) / 100)
}
function bcVendorSubtotalWithTax(vg) {
  return bcVendorTotalAmount(vg) + bcVendorTaxAmount(vg)
}
function bcVendorDiscountAmount(vg) {
  const pct = barcodeForm.value.discount_percent
  if (pct == null) return 0
  return Math.round((bcVendorSubtotalWithTax(vg) * (100 - pct)) / 100)
}
function bcVendorTotalWithTax(vg) {
  return bcVendorSubtotalWithTax(vg) - bcVendorDiscountAmount(vg)
}

// === row 編輯 ===
function onRowQtyChange(row, v) {
  row.qty = v || 0
  if (row.purchase_item_id && row.outstanding_qty != null && row.qty > row.outstanding_qty) {
    row.status = 'warning'
  } else if (row.purchase_item_id) {
    row.status = 'ok'
  }
}

function onRowPriceChange(row, v) {
  row.purchase_price_twd = v || 0
  // payload 送出時以 purchase_price_twd 為準
}

// === 提交 ===
async function submitBarcodeForm() {
  if (barcodeSubmitting.value) return
  if (!canSubmitBarcode.value) return

  // 攤平所有 customer group 的 vendor_groups → stocks[]
  const flatStocks = []
  for (const cg of customerGroups.value) {
    const vGroups = cg.vendor_groups
      .filter((g) => g.items.length > 0)
      .sort((a, b) => (a.earliest_purchase_date || '99999999').localeCompare(b.earliest_purchase_date || '99999999'))
    for (const g of vGroups) {
      // 同 (product_id, size_group_id, purchase_item_id) 聚合成一筆 StockItem,sizes 累加
      // purchase_item_id 必須納入 key:同型號 FIFO 跨多張同廠商 PO 時會 emit 不同 PI,後端單列只能掛一個 PI
      const itemMap = new Map()
      for (const it of g.items) {
        const piKey = it.purchase_item_id ?? 'null'
        const key = `${it.product_id}-${it.size_group_id || 'null'}-${piKey}`
        if (!itemMap.has(key)) {
          itemMap.set(key, {
            product_id: it.product_id,
            size_group_id: it.size_group_id || null,
            purchase_item_id: it.purchase_item_id || null,
            advice_price: it.advice_price || 0,
            discount: it.discount || 0,
            purchase_price: it.purchase_price_twd || 0,
            non_tax_price: it.non_tax_price || it.purchase_price_twd || 0,
            supplement: it.supplement || 0,
            sizes: [],
          })
        }
        const grp = itemMap.get(key)
        const existing = grp.sizes.find((s) => s.size_option_id === it.size_option_id)
        if (existing) existing.qty += it.qty || 0
        else grp.sizes.push({ size_option_id: it.size_option_id, qty: it.qty || 0 })
      }
      flatStocks.push({
        customer_id: cg.customer_id,
        vendor_id: g.vendor_id,
        vendor_stock_no: '',
        items: [...itemMap.values()].map((it, idx) => ({ ...it, item_order: idx })),
      })
    }
  }

  try {
    await ElMessageBox.confirm(`將建立 ${flatStocks.length} 張進貨單`, '確認建立', { type: 'warning' })
  } catch {
    return
  }

  const payload = {
    shared_header: {
      stock_date: barcodeForm.value.stock_date,
      stock_mode: barcodeForm.value.stock_mode,
      deal_mode: barcodeForm.value.deal_mode,
      fill_person_id: barcodeForm.value.fill_person_id,
      close_month: barcodeForm.value.close_month,
      remark: barcodeForm.value.remark || '',
      tax_mode: barcodeForm.value.tax_mode,
      tax_rate: barcodeForm.value.tax_rate,
      discount_percent: barcodeForm.value.discount_percent,
      input_mode: 2,
    },
    stocks: flatStocks,
  }

  barcodeSubmitting.value = true
  try {
    const res = await createStockBatch(payload)
    const created = res.Data?.stocks || []
    ElMessage.success(`已建立 ${created.length} 張進貨單:${created.map((s) => s.stock_no).join(', ')}`)
    emit('update:show', false)
    emit('created', created)
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '批次建單失敗')
  } finally {
    barcodeSubmitting.value = false
  }
}

function goBackBarcodeStep() {
  barcodeStep.value = 1
  customerGroups.value = []
  activeCustomerTab.value = ''
  parseErrors.value = []
  txtFileName.value = ''
  totalEntries.value = 0
}

// === label / tab 顯示 ===
function tabLabel(g) {
  return `${g.vendor_code} ${g.vendor_name} (${g.items.length})`
}

function customerTabLabel(cg) {
  const total = cg.vendor_groups.reduce((s, g) => s + g.items.length, 0) + cg.no_vendor_items.length
  return `${cg.customer_code} ${cg.customer_name} (${total})`
}
</script>

<template>
  <el-dialog
    v-model="showProxy"
    top="1vh"
    :close-on-click-modal="false"
    class="crud-dialog barcode-stock-dialog"
    :destroy-on-close="true"
    width="90vw"
  >
    <template #header>
      <div style="display: flex; align-items: center; gap: 16px">
        <span>條碼輸入進貨</span>
        <span v-if="txtFileName" style="color: #999; font-size: 16px">{{ txtFileName }}</span>
      </div>
    </template>

    <!-- Step 1: 上傳 -->
    <div v-if="barcodeStep === 1" v-loading="barcodeLoading" element-loading-text="解析中…">
      <el-form v-enter-next :model="barcodeForm" label-width="100px" size="large">
        <div class="form-grid-3">
          <el-form-item label="異動代碼">
            <el-radio-group v-model="barcodeForm.stock_mode" disabled>
              <el-radio :value="1">進貨</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="交易方式">
            <el-radio-group v-model="barcodeForm.deal_mode">
              <el-radio :value="1">買斷</el-radio>
              <el-radio :value="2">寄賣</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="結帳月份">
            <el-input v-model="barcodeForm.close_month" placeholder="YYYYMM" style="width: 140px" />
          </el-form-item>
        </div>
        <div class="form-grid-3">
          <el-form-item label="進貨日期">
            <el-input v-model="barcodeForm.stock_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="業務助理">
            <el-select v-model="barcodeForm.fill_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item />
        </div>
        <div class="form-grid-3">
          <el-form-item label="備註" style="grid-column: span 3">
            <el-input v-model="barcodeForm.remark" type="textarea" :rows="1" />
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
    <div v-else v-loading="barcodeLoading">
      <div style="margin-bottom: 8px; display: flex; align-items: center; gap: 16px">
        <el-button link type="primary" @click="goBackBarcodeStep">
          <el-icon><ArrowLeft /></el-icon> 上一步(重新上傳)
        </el-button>
        <span class="font-600">
          將建立 <span style="color: var(--el-color-primary)">{{ vendorGroupCount }}</span> 張進貨單,合計 {{ bcTotalQty }} 件 / {{ bcTotalAmount }} 元
          <span v-if="totalEntries">({{ totalEntries }} 筆條碼)</span>
          <span v-if="totalNoVendorCount" style="color: #f56c6c; margin-left: 12px"> ⚠ {{ totalNoVendorCount }} 筆無廠商待處理 </span>
        </span>
      </div>

      <!-- 全域錯誤 -->
      <div v-if="parseErrors.length" class="barcode-errors mb-4">
        <el-alert :type="parseErrors.every((e) => e.level === 'warning') ? 'warning' : 'error'" :closable="false" class="mb-2">
          <template #title>
            {{ parseErrors.filter((e) => e.level !== 'warning').length }} 筆錯誤
            <span v-if="parseErrors.some((e) => e.level === 'warning')">
              / {{ parseErrors.filter((e) => e.level === 'warning').length }} 筆警告
            </span>
            <span style="font-weight: 400; color: #666">- 錯誤行不會計入任何進貨單</span>
          </template>
        </el-alert>
        <el-table :data="parseErrors" stripe size="small" max-height="200">
          <el-table-column label="級別" width="70" align="center">
            <template #default="{ row }">
              <el-tag :type="row.level === 'warning' ? 'warning' : 'danger'" size="small">
                {{ row.level === 'warning' ? '警告' : '錯誤' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="行號" width="70" align="center">
            <template #default="{ row }">{{ row.line_no || '—' }}</template>
          </el-table-column>
          <el-table-column prop="raw_line" label="原始內容" min-width="200" show-overflow-tooltip />
          <el-table-column prop="barcode" label="條碼" width="160" />
          <el-table-column prop="reason" label="錯誤原因" min-width="200" />
        </el-table>
      </div>

      <div v-if="customerGroups.length === 0" style="padding: 32px; text-align: center; color: #999">無可用資料</div>

      <!-- 外層: 客戶 (庫點) tabs -->
      <el-tabs v-if="customerGroups.length" v-model="activeCustomerTab" type="border-card">
        <el-tab-pane v-for="cg in customerGroups" :key="`cust-${cg.customer_id}`" :name="`cust-${cg.customer_id}`" :label="customerTabLabel(cg)">
          <!-- 該庫點的後端錯誤 -->
          <div v-if="cg.errors.length" class="mb-2">
            <el-alert type="error" :closable="false" class="mb-2">
              <template #title>{{ cg.errors.length }} 筆條碼無法比對</template>
            </el-alert>
            <el-table :data="cg.errors" stripe size="small" max-height="160">
              <el-table-column label="行號" width="70" align="center">
                <template #default="{ row }">{{ row.line_no || '—' }}</template>
              </el-table-column>
              <el-table-column prop="raw_line" label="原始內容" min-width="180" show-overflow-tooltip />
              <el-table-column prop="barcode" label="條碼" width="160" />
              <el-table-column prop="reason" label="錯誤原因" min-width="180" />
            </el-table>
          </div>

          <!-- 內層: 廠商 tabs -->
          <div v-if="cg.vendor_groups.length || cg.no_vendor_items.length" class="vendor-tabs-wrap">
            <el-tabs v-model="cg.active_vendor_tab" type="card">
              <el-tab-pane v-for="g in cg.vendor_groups" :key="'v-' + g.vendor_id" :name="`v-${g.vendor_id}`">
                <template #label>
                  <span>{{ tabLabel(g) }}</span>
                </template>
              </el-tab-pane>
              <el-tab-pane v-if="cg.no_vendor_items.length" name="no_vendor">
                <template #label>
                  <span style="color: #f56c6c">⚠ 無廠商 ({{ cg.no_vendor_items.length }})</span>
                </template>
              </el-tab-pane>
            </el-tabs>
          </div>

          <!-- 「無廠商」一鍵帶入主要廠商 -->
          <div
            v-if="cg.active_vendor_tab === 'no_vendor' && cg.no_vendor_items.length"
            style="
              display: flex;
              align-items: center;
              flex-wrap: wrap;
              gap: 12px;
              padding: 8px 12px;
              margin-bottom: 8px;
              background: #fef0f0;
              border: 1px solid #fbc4c4;
              border-radius: 4px;
            "
          >
            <span style="color: #f56c6c; font-weight: 600">這些條碼沒有對應的未交採購單:</span>
            <el-button size="small" type="primary" plain @click="assignNoVendorByMainVendor(cg)"> ⚡ 一鍵帶入主要廠商 </el-button>
            <span style="color: #999; font-size: 15px">(亦可逐筆按「⚙ 切廠商」)</span>
          </div>

          <!-- 表格 -->
          <el-table v-if="currentCustomerGroup === cg && cg.active_vendor_tab" :data="currentTabItems" stripe size="small" border max-height="420">
            <el-table-column prop="barcode" label="條碼" min-width="140" />
            <el-table-column label="型號" min-width="160">
              <template #default="{ row }">
                <div class="font-600">{{ row.model_code }}</div>
                <div style="color: #999; font-size: 14px">{{ row.product_name }}</div>
              </template>
            </el-table-column>
            <el-table-column prop="size_label" label="尺碼" width="70" align="center" />
            <el-table-column label="數量" width="110">
              <template #default="{ row }">
                <el-input-number
                  :model-value="row.qty"
                  :min="0"
                  size="small"
                  @change="(v) => onRowQtyChange(row, v)"
                  :controls="false"
                  style="width: 80px"
                />
              </template>
            </el-table-column>
            <el-table-column label="進價 (TWD)" width="120">
              <template #default="{ row }">
                <el-input-number
                  :model-value="row.purchase_price_twd"
                  :precision="0"
                  size="small"
                  @change="(v) => onRowPriceChange(row, v)"
                  :controls="false"
                  style="width: 100px"
                />
              </template>
            </el-table-column>
            <el-table-column label="金額" width="100" align="right">
              <template #default="{ row }">{{ Math.round((row.qty || 0) * (row.purchase_price_twd || 0)) }}</template>
            </el-table-column>
            <el-table-column label="採購單號" min-width="140">
              <template #default="{ row }">
                <span v-if="row.purchase_no">{{ row.purchase_no }}</span>
                <span v-else style="color: #999">—</span>
              </template>
            </el-table-column>
            <el-table-column label="未交量" width="70" align="center">
              <template #default="{ row }">
                <span v-if="row.outstanding_qty != null">{{ row.outstanding_qty }}</span>
                <span v-else style="color: #999">—</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="120" fixed="right">
              <template #default="{ row }">
                <el-button type="primary" link size="small" @click="openVendorSwitch(cg, row)">⚙ 切廠商</el-button>
                <el-button v-if="row._tabKey === 'no_vendor'" type="danger" link size="small" @click="removeFromNoVendor(cg, row)">✕</el-button>
              </template>
            </el-table-column>
          </el-table>

          <!-- 該廠商分組表尾 -->
          <div v-if="activeVendorGroupOf(cg)" class="stock-footer mt-4">
            <div class="footer-cell">
              合計數量: <b>{{ bcVendorTotalQty(activeVendorGroupOf(cg)) }}</b>
            </div>
            <div class="footer-cell">
              累計金額: <b>{{ bcVendorTotalAmount(activeVendorGroupOf(cg)) }}</b>
            </div>
            <div class="footer-cell">
              <el-radio-group v-model="barcodeForm.tax_mode" size="small">
                <el-radio :value="1">含稅</el-radio>
                <el-radio :value="2">應稅</el-radio>
              </el-radio-group>
            </div>
            <div class="footer-cell">
              稅金%數: <el-input-number v-model="barcodeForm.tax_rate" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
            </div>
            <div class="footer-cell">
              折扣%數:
              <el-input-number v-model="barcodeForm.discount_percent" :min="0" :max="100" :precision="2" size="small" style="width: 100px" />
            </div>
            <div class="footer-cell">
              稅金金額: <b>{{ bcVendorTaxAmount(activeVendorGroupOf(cg)) }}</b>
            </div>
            <div class="footer-cell">
              合計金額: <b>{{ bcVendorSubtotalWithTax(activeVendorGroupOf(cg)) }}</b>
            </div>
            <div class="footer-cell"></div>
            <div class="footer-cell">
              折扣金額: <b>{{ bcVendorDiscountAmount(activeVendorGroupOf(cg)) }}</b>
            </div>
            <div class="footer-cell"></div>
            <div class="footer-cell">
              沖銷金額: <b>{{ bcVendorTotalWithTax(activeVendorGroupOf(cg)) }}</b>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 廠商切換 popover -->
    <el-dialog v-model="switchPopover.visible" title="切換廠商" width="480px" :close-on-click-modal="true" append-to-body>
      <div v-if="switchPopover.row">
        <div style="margin-bottom: 12px; color: #666">
          <div>
            庫點: <b>{{ switchPopover.customerGroup?.customer_code }} {{ switchPopover.customerGroup?.customer_name }}</b>
          </div>
          <div>
            型號 <b>{{ switchPopover.row.model_code }}</b> / 尺碼 <b>{{ switchPopover.row.size_label }}</b>
          </div>
        </div>
        <el-select
          placeholder="搜尋廠商(code 或名稱)"
          filterable
          style="width: 100%"
          :no-data-text="allowedVendorsForCurrent.length === 0 ? '此型號未掛任何廠商' : ''"
          @change="(val) => switchRowVendor(switchPopover.customerGroup, switchPopover.row, val)"
        >
          <el-option v-for="v in allowedVendorsForCurrent" :key="v.id" :value="v.id" :label="`${v.code} ${v.short_name || v.name}`">
            <span>{{ v.code }} {{ v.short_name || v.name }}</span>
            <el-tag
              v-if="candidateVendorsFor(switchPopover.customerGroup, switchPopover.row).some((c) => c.vendor_id === v.id)"
              type="success"
              size="small"
              style="margin-left: 8px"
              >候選</el-tag
            >
          </el-option>
        </el-select>
        <el-button link type="danger" @click="moveRowToNoVendor(switchPopover.customerGroup, switchPopover.row)" style="margin-top: 12px">
          清除廠商 / 移至「無廠商」
        </el-button>
      </div>
    </el-dialog>

    <template #footer>
      <el-button @click="emit('update:show', false)">取消</el-button>
      <el-button
        v-if="barcodeStep === 2"
        type="primary"
        :loading="barcodeSubmitting"
        :disabled="!canSubmitBarcode"
        :title="totalNoVendorCount > 0 ? '請先將各庫點的「無廠商」tab 全部指派廠商或刪除' : ''"
        @click="submitBarcodeForm"
      >
        確認建立 {{ vendorGroupCount }} 張進貨單
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.stock-footer {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  gap: 0;
  border: 1px solid #dcdfe6;
  font-size: 16px;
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
</style>

<style>
/* el-dialog class 覆寫(不能 scoped) */
.barcode-stock-dialog.el-dialog.crud-dialog {
  width: 95vw !important;
  max-width: none;
}

.barcode-stock-dialog .vendor-tabs-wrap {
  overflow-x: auto;
  overflow-y: hidden;
  margin-bottom: 8px;
}
.barcode-stock-dialog .vendor-tabs-wrap .el-tabs {
  min-width: max-content;
}
.barcode-stock-dialog .vendor-tabs-wrap .el-tabs__header {
  white-space: nowrap;
}
.barcode-stock-dialog .barcode-errors {
  margin-top: 12px;
  padding: 10px 14px;
  background: #fef0f0;
  border: 1px solid #fbc4c4;
  border-radius: 4px;
}
</style>
