<script setup>
import { ArrowLeft, UploadFilled } from '@element-plus/icons-vue'
import { today } from '@/utils/date'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { parseBarcodeTxt } from '@/utils/parseBarcodeTxt'
import { transferBarcodeParse, createTransferBatch } from '@/api/transfer'
import { useOptionsBindings } from '@/composables/useOptionsBindings'

const props = defineProps({
  show: { type: Boolean, default: false },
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
    transfer_date: today(),
    source_store: '',
    fill_person_id: props.authUserId || null,
  }
}

// === 內部 state ===
const barcodeLoading = ref(false)
const barcodeStep = ref(1) // 1=上傳, 2=結果
const barcodeFormRef = ref(null)
const barcodeForm = ref(emptyBarcodeForm())
const txtFileName = ref('')
const totalEntries = ref(0)
// 多調入庫點分頁:[{ dest_store, dest_code, dest_name, items, errors, remark }]
const destGroups = ref([])
const activeStoreTab = ref('')
const globalClientErrors = ref([])
const submitting = ref(false)
const destSwitchPopover = ref({
  visible: false,
  sourceGroup: null,
  row: null,
  mode: 'existing', // 'existing' | 'new'
  targetDestStore: null,
  newDestStore: null,
})

const barcodeRules = {
  transfer_date: [{ required: true, message: '請選擇日期', trigger: 'blur' }],
  source_store: [{ required: true, message: '請選擇調出庫點', trigger: 'change' }],
}

// === 庫點下拉 filter ===
const {
  displayed: displayedBranchCustomers,
  filterMethod: branchFilterMethod,
  onVisibleChange: onBranchVisibleChange,
} = useCodeQueryFilter(() => props.branchCustomers)

// dialog 開啟時 reset state
watch(
  () => props.show,
  async (v) => {
    if (!v) return
    barcodeForm.value = emptyBarcodeForm()
    txtFileName.value = ''
    totalEntries.value = 0
    destGroups.value = []
    activeStoreTab.value = ''
    globalClientErrors.value = []
    barcodeStep.value = 1
    try {
      await props.loadOptions()
      const branch01 = props.branchCustomers.find((c) => c.code === '01')
      if (branch01) barcodeForm.value.source_store = branch01.branch_code
    } catch {}
  },
)

// === 上傳處理 ===
function handleTxtUpload(file) {
  // 上傳前先驗證表單(調出庫點必填)
  if (!barcodeForm.value.source_store) {
    ElMessage.warning('請先選擇調出庫點')
    return false
  }
  const reader = new FileReader()
  reader.onload = async (e) => {
    const text = e.target.result
    // parseBarcodeTxt 第一欄解讀為「調入庫點 code」
    const { byCustCode: byDestCode, formatErrors, totalCount } = parseBarcodeTxt(text)
    const globalErrs = [...formatErrors]

    if (byDestCode.size === 0 && globalErrs.length === 0) {
      ElMessage.error('TXT 檔無有效內容')
      return
    }

    const groupSpecs = []
    for (const [code, codeMap] of byDestCode.entries()) {
      const branch = props.branchCustomers.find((c) => c.code === code)
      const entryList = [...codeMap.values()]
      if (!branch) {
        for (const en of entryList) {
          globalErrs.push({
            line_no: en.line_no,
            raw_line: en.raw_line,
            barcode: en.barcode,
            reason: `調入庫點代碼 "${code}" 不存在`,
            level: 'error',
          })
        }
        continue
      }
      groupSpecs.push({ code, branch, entryList })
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
      // 每個調入庫點各呼叫一次 barcode-parse(因為同條碼可能對應多個調入庫點,需分別保留)
      const results = await Promise.all(
        groupSpecs.map((g) =>
          transferBarcodeParse({
            entries: g.entryList.map((en) => ({ barcode: en.barcode, qty: en.qty })),
          })
            .then((res) => ({ spec: g, data: res.Data || {} }))
            .catch((err) => ({ spec: g, error: err })),
        ),
      )

      const failed = results.filter((r) => r.error)
      if (failed.length) {
        ElMessage.error(`${failed.length} 個調入庫點解析失敗`)
        barcodeLoading.value = false
        return
      }

      destGroups.value = results.map(({ spec, data }) => {
        const beErrors = (data.errors || []).map((be) => {
          // 從原 entryList 找回 line_no / raw_line
          const en = spec.entryList.find((e) => e.barcode === be.barcode)
          return {
            line_no: en?.line_no || null,
            raw_line: en?.raw_line || '',
            barcode: be.barcode,
            reason: be.reason,
            level: 'error',
          }
        })
        return {
          dest_store: spec.branch.branch_code,
          dest_code: spec.branch.code,
          dest_name: spec.branch.name,
          items: (data.items || []).map((it) => ({
            ...it,
            unit_price: it.unit_price || 0,
            item_confirmed: false,
          })),
          errors: beErrors,
          remark: '',
        }
      })

      activeStoreTab.value = destGroups.value[0] ? `d-${destGroups.value[0].dest_store}` : ''
      barcodeStep.value = 2

      const totalGroupErr = destGroups.value.reduce((s, g) => s + g.errors.length, 0)
      const totalErr = totalGroupErr + globalClientErrors.value.length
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
const totalGroupCount = computed(() => destGroups.value.filter((g) => g.items.length > 0).length)
const totalGroupQty = computed(() => destGroups.value.reduce((s, g) => s + g.items.reduce((a, i) => a + (i.qty || 0), 0), 0))

const sourceCustomer = computed(() => props.branchCustomers.find((c) => c.branch_code === barcodeForm.value.source_store) || null)

function storeTabLabel(g) {
  return `${g.dest_code} ${g.dest_name} (${g.items.length})`
}

function groupTotalQty(g) {
  return g.items.reduce((s, i) => s + (i.qty || 0), 0)
}

function groupTotalAmount(g) {
  return g.items.reduce((s, i) => s + Math.round((i.qty || 0) * (i.unit_price || 0)), 0)
}

function rowAmount(it) {
  return Math.round((it.qty || 0) * (it.unit_price || 0))
}

function removeRow(g, row) {
  const idx = g.items.indexOf(row)
  if (idx >= 0) g.items.splice(idx, 1)
}

function setAllConfirmed(g, val) {
  for (const it of g.items) it.item_confirmed = val
}

// === 切調入庫點 (參照 BarcodeShipmentDialog 切客戶/BarcodeStockDialog 切廠商) ===
function openDestSwitch(g, row) {
  destSwitchPopover.value = {
    visible: true,
    sourceGroup: g,
    row,
    mode: 'existing',
    targetDestStore: null,
    newDestStore: null,
  }
}

function moveRowToDest(sourceGroup, row, targetDestStore) {
  if (!sourceGroup || !row || !targetDestStore) return
  if (sourceGroup.dest_store === targetDestStore) {
    destSwitchPopover.value.visible = false
    return
  }
  const idx = sourceGroup.items.indexOf(row)
  if (idx >= 0) sourceGroup.items.splice(idx, 1)

  let target = destGroups.value.find((x) => x.dest_store === targetDestStore)
  if (!target) {
    const branch = props.branchCustomers.find((c) => c.branch_code === targetDestStore)
    if (!branch) {
      ElMessage.error('目標庫點不存在')
      return
    }
    target = {
      dest_store: branch.branch_code,
      dest_code: branch.code,
      dest_name: branch.name,
      items: [],
      errors: [],
      remark: '',
    }
    destGroups.value.push(target)
  }
  target.items.push(row)
  activeStoreTab.value = `d-${targetDestStore}`
  destSwitchPopover.value.visible = false
}

function confirmDestSwitch() {
  const p = destSwitchPopover.value
  let targetCode = null
  if (p.mode === 'existing') targetCode = p.targetDestStore
  else if (p.mode === 'new') targetCode = p.newDestStore
  if (!targetCode) {
    ElMessage.warning('請選擇目標調入庫點')
    return
  }
  moveRowToDest(p.sourceGroup, p.row, targetCode)
}

const switchableDestGroups = computed(() => {
  const src = destSwitchPopover.value.sourceGroup
  if (!src) return []
  return destGroups.value.filter((g) => g.dest_store !== src.dest_store)
})

// === 提交 ===
async function submitBarcodeForm() {
  if (submitting.value) return
  try {
    await barcodeFormRef.value.validate()
  } catch {
    return
  }

  const validGroups = destGroups.value.filter((g) => g.items.length > 0)
  if (!validGroups.length) {
    ElMessage.warning('沒有可調撥的項目')
    return
  }

  try {
    await ElMessageBox.confirm(`將建立 ${validGroups.length} 張調撥單,確定?`, '確認建立', { type: 'warning' })
  } catch {
    return
  }

  // 將每張調撥單的 items 依 (product_id, size_group_id, unit_price, item_confirmed) 合併,sizes 累加
  const transfers = validGroups.map((g) => {
    const groupMap = new Map()
    for (const item of g.items) {
      const key = `${item.product_id}-${item.size_group_id}-${item.unit_price || 0}-${item.item_confirmed ? 1 : 0}`
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          product_id: item.product_id,
          size_group_id: item.size_group_id,
          unit_price: item.unit_price || 0,
          item_confirmed: !!item.item_confirmed,
          sizes: [],
        })
      }
      const grp = groupMap.get(key)
      const existing = grp.sizes.find((s) => s.size_option_id === item.size_option_id)
      if (existing) existing.qty += item.qty
      else grp.sizes.push({ size_option_id: item.size_option_id, qty: item.qty })
    }
    return {
      dest_store: g.dest_store,
      remark: g.remark || '',
      items: [...groupMap.values()].map((it, idx) => ({ ...it, item_order: idx })),
    }
  })

  const payload = {
    shared_header: {
      transfer_date: barcodeForm.value.transfer_date,
      source_store: barcodeForm.value.source_store,
      fill_person_id: barcodeForm.value.fill_person_id,
      input_mode: 2,
    },
    transfers,
  }

  submitting.value = true
  try {
    const res = await createTransferBatch(payload)
    const created = res.Data?.transfers || []
    ElMessage.success(`已建立 ${created.length} 張調撥單:${created.map((t) => t.transfer_no).join(', ')}`)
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
  destGroups.value = []
  activeStoreTab.value = ''
  txtFileName.value = ''
  totalEntries.value = 0
  globalClientErrors.value = []
}

function close() {
  emit('update:show', false)
}
</script>

<template>
  <el-dialog
    :model-value="show"
    @update:model-value="emit('update:show', $event)"
    top="1vh"
    :close-on-click-modal="false"
    class="crud-dialog barcode-transfer-dialog"
    :destroy-on-close="true"
    width="90vw"
  >
    <template #header>
      <div style="display: flex; align-items: center; gap: 16px">
        <span>條碼輸入調撥</span>
        <span v-if="sourceCustomer" class="font-600" style="color: var(--el-color-primary)">
          調出庫點 {{ sourceCustomer.code }} {{ sourceCustomer.name }}
        </span>
        <span v-if="txtFileName" style="color: #999; font-size: 20px">{{ txtFileName }}</span>
      </div>
    </template>

    <!-- Step 1: 上傳 -->
    <div v-show="barcodeStep === 1" v-loading="barcodeLoading" element-loading-text="解析中…">
      <el-form v-enter-next ref="barcodeFormRef" :model="barcodeForm" :rules="barcodeRules" label-width="125px" size="large">
        <div class="form-grid-3">
          <el-form-item label="調撥日期" prop="transfer_date">
            <el-input v-model="barcodeForm.transfer_date" placeholder="YYYYMMDD" />
          </el-form-item>
          <el-form-item label="調出庫點" prop="source_store">
            <el-select
              v-model="barcodeForm.source_store"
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
          <el-form-item label="填單人員">
            <el-select v-model="barcodeForm.fill_person_id" placeholder="請選擇" clearable filterable v-bind="adminsBind">
              <el-option v-for="a in admins" :key="a.id" :label="a.account + ' ' + a.name" :value="a.id" />
            </el-select>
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
        <template #tip>
          <div class="el-upload__tip">每行格式:<b>{調入庫點code} {條碼} [數量]</b>(數量預設 1)</div>
        </template>
      </el-upload>
    </div>

    <!-- Step 2: 結果 -->
    <div v-show="barcodeStep === 2" v-loading="barcodeLoading">
      <div style="margin-bottom: 8px; display: flex; align-items: center; gap: 16px">
        <el-button link type="primary" @click="goBackBarcodeStep">
          <el-icon><ArrowLeft /></el-icon> 上一步(重新上傳)
        </el-button>
        <span class="font-600">
          將建立 <span style="color: var(--el-color-primary)">{{ totalGroupCount }}</span> 張調撥單,合計 {{ totalGroupQty }} 件
          <span v-if="totalEntries">({{ totalEntries }} 筆條碼)</span>
        </span>
      </div>

      <!-- 全域錯誤 -->
      <div v-if="globalClientErrors.length" class="mb-4">
        <el-alert type="error" :closable="false" class="mb-2">
          <template #title>{{ globalClientErrors.length }} 筆全域錯誤(無法歸到任一調入庫點分頁)</template>
        </el-alert>
        <el-table :data="globalClientErrors" stripe size="small" max-height="200">
          <el-table-column prop="line_no" label="行號" width="88" align="center" />
          <el-table-column prop="raw_line" label="原始內容" min-width="275" show-overflow-tooltip />
          <el-table-column prop="barcode" label="條碼" width="225" />
          <el-table-column prop="reason" label="錯誤原因" />
        </el-table>
      </div>

      <div v-if="destGroups.length === 0" style="padding: 32px; text-align: center; color: #999">無可用資料</div>

      <el-tabs v-if="destGroups.length" v-model="activeStoreTab" type="card">
        <el-tab-pane v-for="g in destGroups" :key="`d-${g.dest_store}`" :name="`d-${g.dest_store}`" :label="storeTabLabel(g)">
          <!-- 該調入庫點的錯誤 -->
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

          <!-- 該調入庫點的批次操作 + 備註 -->
          <div class="bc-toolbar">
            <span style="white-space: nowrap; color: #606266">備註:</span>
            <el-input v-model="g.remark" placeholder="此調撥單備註" size="small" style="flex: 1" />
            <el-button size="small" @click="setAllConfirmed(g, true)">全部勾選確認</el-button>
            <el-button size="small" @click="setAllConfirmed(g, false)">全部取消</el-button>
          </div>

          <!-- 該調入庫點的成功列表 -->
          <el-table :data="g.items" stripe size="small" border max-height="500">
            <el-table-column type="index" label="#" width="50" />
            <el-table-column prop="model_code" label="型號" width="160" />
            <el-table-column prop="product_name" label="品名" min-width="180" />
            <el-table-column prop="size_label" label="尺碼" width="80" align="center" />
            <el-table-column prop="qty" label="數量" width="80" align="center" />
            <el-table-column label="單價" width="120" align="right">
              <template #default="{ row }">
                <el-input-number v-model="row.unit_price" :min="0" :controls="false" :precision="0" :step="1" size="small" class="bc-price-input" />
              </template>
            </el-table-column>
            <el-table-column label="確認" width="60" align="center">
              <template #default="{ row }">
                <el-checkbox v-model="row.item_confirmed" />
              </template>
            </el-table-column>
            <el-table-column label="合計" width="120" align="right">
              <template #default="{ row }">{{ rowAmount(row) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="140" fixed="right" align="center">
              <template #default="{ row }">
                <el-button type="primary" link size="small" @click="openDestSwitch(g, row)">⚙ 切庫點</el-button>
                <el-button type="danger" link size="small" @click="removeRow(g, row)">✕</el-button>
              </template>
            </el-table-column>
          </el-table>

          <!-- 該調入庫點的表尾 -->
          <div class="transfer-bc-footer mt-4">
            <span
              >合計數量: <b>{{ groupTotalQty(g) }}</b></span
            >
            <span
              >合計金額: <b>{{ groupTotalAmount(g) }}</b></span
            >
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 切調入庫點 popover -->
    <el-dialog v-model="destSwitchPopover.visible" title="移至其他調入庫點分頁" width="480px" append-to-body :close-on-click-modal="true">
      <div v-if="destSwitchPopover.row" style="margin-bottom: 12px; color: #666">
        來源調入庫點:
        <b>{{ destSwitchPopover.sourceGroup?.dest_code }} {{ destSwitchPopover.sourceGroup?.dest_name }}</b>
        <div style="margin-top: 4px">
          型號 <b>{{ destSwitchPopover.row.model_code }}</b> / 尺碼 <b>{{ destSwitchPopover.row.size_label }}</b> / 數量
          <b>{{ destSwitchPopover.row.qty }}</b>
        </div>
      </div>
      <el-radio-group v-model="destSwitchPopover.mode" style="margin-bottom: 12px">
        <el-radio value="existing">移至既有分頁</el-radio>
        <el-radio value="new">+新增調入庫點分頁</el-radio>
      </el-radio-group>
      <el-select
        v-if="destSwitchPopover.mode === 'existing'"
        v-model="destSwitchPopover.targetDestStore"
        placeholder="選擇目標調入庫點分頁"
        filterable
        style="width: 100%"
      >
        <el-option
          v-for="g in switchableDestGroups"
          :key="g.dest_store"
          :label="`${g.dest_code} ${g.dest_name} (${g.items.length} 筆)`"
          :value="g.dest_store"
        />
      </el-select>
      <el-select
        v-else
        v-model="destSwitchPopover.newDestStore"
        placeholder="選擇新庫點(不在既有分頁中)"
        filterable
        :filter-method="branchFilterMethod"
        @visible-change="onBranchVisibleChange"
        style="width: 100%"
      >
        <el-option
          v-for="c in displayedBranchCustomers.filter((c) => !destGroups.some((g) => g.dest_store === c.branch_code))"
          :key="c.id"
          :label="`${c.code} ${c.name}`"
          :value="c.branch_code"
        />
      </el-select>
      <template #footer>
        <el-button @click="destSwitchPopover.visible = false">取消</el-button>
        <el-button type="primary" @click="confirmDestSwitch">確認搬動</el-button>
      </template>
    </el-dialog>

    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button v-if="barcodeStep === 2 && totalGroupCount > 0" type="primary" :loading="submitting" @click="submitBarcodeForm">
        確認建立 {{ totalGroupCount }} 張調撥單
      </el-button>
    </template>
  </el-dialog>
</template>

<style>
.barcode-transfer-dialog.el-dialog.crud-dialog {
  width: 90vw !important;
  max-width: none;
}
</style>

<style scoped>
.bc-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.bc-price-input {
  width: 100px;
}

.transfer-bc-footer {
  display: flex;
  gap: 24px;
  justify-content: flex-end;
  padding: 12px 8px;
  font-size: 14px;
  border-top: 1px solid #ebeef5;
}
</style>
