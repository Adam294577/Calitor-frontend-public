<script setup>
import { getProducts, getProduct, createProduct, updateProduct, deleteProduct } from '@/api/product'
import { getProductBrands, getBrands, getProductCategories, getSizeGroups, getMaterialOptions, getCurrencies } from '@/api/masterData'
import { uploadProductImage, deleteProductImage } from '@/api/upload'
import { useCrudTable } from '@/hooks/useCrudTable'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { useRowNavigator } from '@/hooks/useRowNavigator'
import { usePermissionStore } from '@/stores/usePermissionStore'
import { useOptionsStore } from '@/stores/useOptionsStore'
import { useOptionsBindings } from '@/composables/useOptionsBindings'
import { useCodeQueryFilter } from '@/composables/useCodeQueryFilter'
import { computeDropdownVendors } from '@/utils/vendorDropdown'
import { today, formatDate } from '@/utils/date'

const { hasPermission } = usePermissionStore()
const optionsStore = useOptionsStore()
const { vendorsBind, currenciesBind } = useOptionsBindings()

const productBrands = ref([])
const brands = ref([])
// 廠商:走 optionsStore 全量載入,前綴優先排序(同進貨/採購單)
const vendors = computed(() => optionsStore.vendors)
const {
  displayed: displayedVendors,
  filterMethod: vendorFilterMethod,
  onVisibleChange: onVendorVisibleChange,
  reset: resetVendorQuery,
} = useCodeQueryFilter(vendors)
const sizeGroups = ref([])
const materialOptions = ref({ material_outer: [], material_inner: [], toe_cap_trim: [], lining: [], sock: [], sole: [] })
const categoryLists = ref({ 1: [], 2: [], 3: [], 4: [], 5: [] })
const filterModelCode = ref('')
const filterNameSpec = ref('')
const filterBrand = ref(null)
const filterRecBrand = ref(null)
const filterVendor = ref(null)

function formatCreatedOn(val) {
  if (!val) return today()
  return formatDate(val)
}

const emptyForm = () => ({
  model_code: '',
  currency: '',
  name_spec: '',
  created_on_display: today(),
  msrp: '',
  special_price: '',
  original_price: '',
  wholesale_tax_incl: '',
  wholesale_discount: '',
  brand_id: null,
  product_brand_id: null,
  trade_mode: 1,
  is_visible: true,
  season: '',
  remark: '',
  material_outer: '',
  material_inner: '',
  toe_cap_trim: '',
  lining: '',
  sock: '',
  sole: '',
  image_url: '',
  size1_group_id: null,
  size2_group_id: null,
  size3_group_id: null,
  category_maps: [],
  product_vendors: [
    { vendor_id: null, cost_discount: '', cost_start: '', cost_last: '', original_price: '', is_primary: true },
    { vendor_id: null, cost_discount: '', cost_start: '', cost_last: '', original_price: '', is_primary: false },
    { vendor_id: null, cost_discount: '', cost_start: '', cost_last: '', original_price: '', is_primary: false },
  ],
})

function buildFormFromRow(row) {
  const f = emptyForm()
  const simpleKeys = [
    'model_code',
    'currency',
    'name_spec',
    'msrp',
    'special_price',
    'original_price',
    'wholesale_tax_incl',
    'wholesale_discount',
    'brand_id',
    'product_brand_id',
    'trade_mode',
    'is_visible',
    'season',
    'remark',
    'material_outer',
    'material_inner',
    'toe_cap_trim',
    'lining',
    'sock',
    'sole',
    'image_url',
    'size1_group_id',
    'size2_group_id',
    'size3_group_id',
  ]
  for (const key of simpleKeys) {
    f[key] = row[key] ?? f[key]
  }
  f.created_on_display = formatCreatedOn(row.created_on)
  f.category_maps = (row.category_maps || []).map((cm) => ({
    category_type: cm.category_type,
    category1_id: cm.category1_id,
    category2_id: cm.category2_id,
    category3_id: cm.category3_id,
    category4_id: cm.category4_id,
    category5_id: cm.category5_id,
  }))
  const emptyVendor = () => ({
    vendor_id: null,
    cost_discount: '',
    cost_start: '',
    cost_last: '',
    original_price: '',
    is_primary: false,
  })
  const pvs = (row.product_vendors || []).map((pv) => ({
    vendor_id: pv.vendor_id,
    cost_discount: pv.cost_discount || '',
    cost_start: pv.cost_start || '',
    cost_last: pv.cost_last || '',
    original_price: pv.original_price || '',
    is_primary: pv.is_primary || false,
  }))
  while (pvs.length < 3) pvs.push(emptyVendor())
  f.product_vendors = pvs.slice(0, 3)
  return f
}

// 編輯模式下「儲存後不關閉」勾選狀態,預設打勾
const keepOpenAfterSave = ref(true)

const {
  items,
  total,
  currentPage,
  pageSize,
  loading,
  showDialog,
  dialogTitle,
  formRef,
  form,
  fetchData,
  doSearch,
  resetSearch,
  handlePageChange,
  handleSizeChange,
  openCreate,
  openEdit: _openEdit,
  submitForm: _submitForm,
  editingId,
  handleDelete,
} = useCrudTable({
  api: { list: getProducts, create: createProduct, update: updateProduct, delete: deleteProduct },
  label: '商品',
  emptyForm,
  deleteLabel: (row) => row.model_code,
  mapEditRow: buildFormFromRow,
  buildParams: () => {
    const p = {}
    if (filterModelCode.value) p.model_code = filterModelCode.value
    if (filterNameSpec.value) p.name_spec = filterNameSpec.value
    if (filterBrand.value) p.product_brand_id = filterBrand.value
    if (filterRecBrand.value) p.brand_id = filterRecBrand.value
    if (filterVendor.value) p.vendor_id = filterVendor.value
    return p
  },
  manualSearch: true,
  onReset: () => {
    filterModelCode.value = ''
    filterNameSpec.value = ''
    filterBrand.value = null
    filterRecBrand.value = null
    filterVendor.value = null
  },
  // 編輯模式 + 勾選「儲存後不關閉」時,儲存成功不關 dialog
  keepOpenAfterSubmit: () => keepOpenAfterSave.value && !!editingId.value,
})

// 深度防禦:就算 query 殘留(未來新觸發路徑),form 已選的 vendor_id 也要在 dropdown
// options 內,主框就不會 fallback 顯示 raw id。詳見 utils/vendorDropdown.js
const dropdownVendors = computed(() =>
  computeDropdownVendors(
    displayedVendors.value,
    vendors.value,
    (form.value?.product_vendors || []).map((pv) => pv?.vendor_id),
  ),
)

// 編輯時呼叫單筆 API 取完整資料（列表不含 size groups / categories）
const dialogLoading = ref(false)
async function openEdit(row) {
  if (dialogLoading.value) return
  try {
    dialogLoading.value = true
    const res = await getProduct(row.id)
    // form 換筆前必須清掉 vendor 下拉殘留的 query —— el-form :key="editingId"
    // 切筆時 unmount el-select 跳過 visible-change(false),page 端 query 不會
    // 自動清,會讓新一筆的 vendor_id 被 filter 掉、主框只顯示 raw id(見
    // spec/0527/option失蹤/plan.md)
    resetVendorQuery()
    _openEdit(res.Data)
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '載入商品詳情失敗')
  } finally {
    dialogLoading.value = false
  }
}

function scrollProductDialogTop() {
  nextTick(() => {
    const dlg = document.querySelector('.product-dialog .el-dialog__body')
    if (dlg) dlg.scrollTop = 0
  })
}

async function openCopy(row) {
  try {
    loading.value = true
    const res = await getProduct(row.id)
    resetVendorQuery()
    form.value = buildFormFromRow(res.Data)
    editingId.value = null
    dialogTitle.value = '複製商品'
    form.value.image_url = ''
    form.value.created_on_display = today()
    showDialog.value = true
    scrollProductDialogTop()
    nextTick(() => formRef.value?.clearValidate())
  } catch (err) {
    ElMessage.error(err.response?.data?.Message || '載入商品詳情失敗')
  } finally {
    loading.value = false
  }
}

async function submitFormAndCopy() {
  try {
    await submitForm()
  } catch {
    return
  }
  if (showDialog.value) return
  form.value.image_url = ''
  form.value.created_on_display = today()
  while (form.value.product_vendors.length < 3) {
    form.value.product_vendors.push({
      vendor_id: null,
      cost_discount: '',
      cost_start: '',
      cost_last: '',
      original_price: '',
      is_primary: false,
    })
  }
  editingId.value = null
  dialogTitle.value = '複製商品'
  showDialog.value = true
  scrollProductDialogTop()
  nextTick(() => formRef.value?.clearValidate())
}

// dialog 開關時鎖定 body scroll
useDialogBodyLock(showDialog)

const { hasPrev, hasNext, goPrev, goNext } = useRowNavigator({
  items,
  editingId,
  openEdit: (row) => openEdit(row),
})

const rules = {
  model_code: [{ required: true, message: '請輸入型號', trigger: 'blur' }],
}

// 批價含稅 → 未稅 即時計算
const wholesaleNet = computed(() => {
  const v = Number(form.value.wholesale_tax_incl)
  return v ? Math.round(v / 1.05) : ''
})

// 商品幣別下拉:走 optionsStore 共用清單,只列啟用中(form 已選的若被停用,仍保留出現)。
// 商品的 currency 純粹是 metadata,不影響進貨成本公式 — 公式由日常作業頁面控制。
const currencies = computed(() => optionsStore.currencies)
const activeCurrencies = computed(() => {
  const list = currencies.value.filter((c) => c.is_active !== false)
  const cur = form.value?.currency
  if (cur && !list.some((c) => c.code === cur)) {
    const stale = currencies.value.find((c) => c.code === cur)
    if (stale) return [...list, stale]
  }
  return list
})

// 原幣價 → 台幣換算（匯率從 currencies API 取得）
const rmbToTwd = ref(0)
const originalPriceTwd = computed(() => {
  const v = Number(form.value.original_price)
  return v && rmbToTwd.value ? Math.round(v * rmbToTwd.value) : ''
})

// allow-create select: blur 時自動帶入已輸入的文字
function confirmInput(event, field) {
  const val = event?.target?.value?.trim()
  if (val) form.value[field] = val
}

// 送出前過濾空廠商
function submitForm() {
  // 防呆: 類別1、類別5 必填，尺碼至少選一個
  const errors = []
  if (!getCategoryValue(1)) errors.push('類別1')
  if (!getCategoryValue(5)) errors.push('類別5')
  if (!form.value.size1_group_id && !form.value.size2_group_id && !form.value.size3_group_id) {
    errors.push('至少選擇一個尺碼')
  }
  if (errors.length) {
    ElMessage.warning(`請填寫: ${errors.join('、')}`)
    return Promise.reject(new Error('validation'))
  }
  // 料號正規化安全網: 去頭尾空白 + 轉大寫（涵蓋未經 input 事件的情況）
  form.value.model_code = (form.value.model_code || '').trim().toUpperCase()
  // 暫存前端顯示用欄位，送出前移除
  const savedDisplay = form.value.created_on_display
  delete form.value.created_on_display
  // 價格欄位確保為數字
  const priceKeys = ['msrp', 'special_price', 'original_price', 'wholesale_tax_incl', 'wholesale_discount']
  priceKeys.forEach((k) => {
    form.value[k] = Number(form.value[k]) || 0
  })
  const vendorPriceKeys = ['cost_discount', 'cost_start', 'cost_last', 'original_price']
  form.value.product_vendors.forEach((pv) => {
    vendorPriceKeys.forEach((k) => {
      pv[k] = Number(pv[k]) || 0
    })
  })
  const original = form.value.product_vendors
  form.value.product_vendors = original.filter((pv) => pv.vendor_id)
  // 儲存過程讓 form / RowNavigator 顯示與上下一筆相同的 loading
  dialogLoading.value = true
  return _submitForm().finally(() => {
    dialogLoading.value = false
    // 恢復顯示用欄位
    form.value.created_on_display = savedDisplay
    // 如果 dialog 還開著（驗證失敗等），恢復 3 筆
    if (showDialog.value) {
      while (form.value.product_vendors.length < 3) {
        form.value.product_vendors.push({
          vendor_id: null,
          cost_discount: '',
          cost_start: '',
          cost_last: '',
          original_price: '',
          is_primary: false,
        })
      }
    }
  })
}

// 廠商操作
function addVendorRow() {
  form.value.product_vendors.push({
    vendor_id: null,
    cost_discount: '',
    cost_start: '',
    cost_last: '',
    original_price: '',
    is_primary: false,
  })
}
function removeVendorRow(index) {
  form.value.product_vendors.splice(index, 1)
}
function clearVendorRow(row) {
  row.vendor_id = null
  row.cost_discount = ''
  row.cost_start = ''
  row.cost_last = ''
  row.original_price = ''
  row.is_primary = false
}

// 類別 helper: 取得某個 level 的選中值
function getCategoryValue(level) {
  const map = form.value.category_maps.find((cm) => cm.category_type === level)
  return map ? map[`category${level}_id`] : null
}
function setCategoryValue(level, val) {
  let map = form.value.category_maps.find((cm) => cm.category_type === level)
  if (val) {
    if (!map) {
      map = { category_type: level, category1_id: null, category2_id: null, category3_id: null, category4_id: null, category5_id: null }
      form.value.category_maps.push(map)
    }
    map[`category${level}_id`] = val
  } else {
    // 移除
    const idx = form.value.category_maps.findIndex((cm) => cm.category_type === level)
    if (idx >= 0) form.value.category_maps.splice(idx, 1)
  }
}

// 圖片上傳（自動壓縮）
const MAX_FILE_SIZE = 2 * 1024 * 1024 // 2MB
const MAX_DIMENSION = 1920 // px

const uploading = ref(false)

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(img.src)
      let { width, height } = img

      // 縮放到 MAX_DIMENSION 以內（等比例）
      if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
        const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height)
        width = Math.round(width * ratio)
        height = Math.round(height * ratio)
      }

      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, width, height)

      // 逐步降低品質直到 < 2MB
      let quality = 0.85
      const tryCompress = () => {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('壓縮失敗'))
              return
            }
            if (blob.size > MAX_FILE_SIZE && quality > 0.3) {
              quality -= 0.1
              tryCompress()
            } else {
              const name = file.name.replace(/\.\w+$/, '.jpg')
              resolve(new File([blob], name, { type: 'image/jpeg' }))
            }
          },
          'image/jpeg',
          quality,
        )
      }
      tryCompress()
    }
    img.onerror = () => reject(new Error('無法讀取圖片'))
    img.src = URL.createObjectURL(file)
  })
}

async function handleImageUpload(uploadFile) {
  const rawFile = uploadFile.file || uploadFile.raw
  if (!rawFile) return false
  uploading.value = true
  try {
    // 不需壓縮的情況：已經夠小且尺寸在範圍內
    let file = rawFile
    if (rawFile.size > MAX_FILE_SIZE) {
      file = await compressImage(rawFile)
    }
    const res = await uploadProductImage(file)
    form.value.image_url = res.Data.object_name
    ElMessage.success('圖片上傳成功')
  } catch (err) {
    ElMessage.error(err.message || '圖片上傳失敗')
  } finally {
    uploading.value = false
  }
  return false
}
async function handleImageRemove() {
  if (form.value.image_url) {
    try {
      await deleteProductImage(form.value.image_url)
    } catch (err) {
      console.warn('刪除圖片失敗', err)
    }
    form.value.image_url = ''
  }
}

// 將 object_name 轉為 proxy URL
const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8002'
function imageProxyUrl(objectName) {
  if (!objectName) return ''
  return `${API_BASE}/api/file/${objectName}`
}

// 下拉資料每次開 dialog 都重新抓一次,避免主檔在他頁被修改後此頁仍顯示舊值。
// 不做永久快取,但用 _loadPromise 對「同時觸發」(onMounted 預載 + watch 開啟)做去重,
// 避免短時間內重複打同一批 API。
let _loadPromise = null
const dropdownLoading = ref(false)

async function loadDropdowns() {
  if (_loadPromise) return _loadPromise
  // 廠商/客戶/管理員走 optionsStore,store 內部自有 loaded 旗標與 invalidate()
  optionsStore.load()
  dropdownLoading.value = true
  _loadPromise = (async () => {
    const results = await Promise.allSettled([
      getProductBrands({ page_size: 9999 }),
      getBrands({ page_size: 9999 }),
      getSizeGroups({ page_size: 9999 }),
      getMaterialOptions({ page_size: 9999 }),
      getCurrencies({ page_size: 9999 }),
      ...[1, 2, 3, 4, 5].map((level) => getProductCategories(level, { page_size: 9999 })),
    ])
    return results
  })()
  const results = await _loadPromise.finally(() => {
    _loadPromise = null
  })
  const [pbRes, brandRes, sgRes, matRes, curRes, ...catResults] = results

  if (pbRes.status === 'fulfilled') productBrands.value = pbRes.value.Data || []
  if (brandRes.status === 'fulfilled') brands.value = brandRes.value.Data
  if (sgRes.status === 'fulfilled') sizeGroups.value = sgRes.value.Data || []

  if (matRes.status === 'fulfilled') {
    const allMat = matRes.value.Data || []
    materialOptions.value = {
      material_outer: allMat.filter((m) => m.kind === 'material_outer'),
      material_inner: allMat.filter((m) => m.kind === 'material_inner'),
      toe_cap_trim: allMat.filter((m) => m.kind === 'toe_cap_trim'),
      lining: allMat.filter((m) => m.kind === 'lining'),
      sock: allMat.filter((m) => m.kind === 'sock'),
      sole: allMat.filter((m) => m.kind === 'sole'),
    }
  }

  if (curRes.status === 'fulfilled') {
    const rmb = (curRes.value.Data || []).find((c) => c.code === 'RMB')
    if (rmb) rmbToTwd.value = rmb.exchange_rate
  }

  for (let i = 0; i < 5; i++) {
    if (catResults[i]?.status === 'fulfilled') {
      categoryLists.value[i + 1] = catResults[i].value.Data || []
    }
  }

  dropdownLoading.value = false
}

// 頁面載入後背景預載下拉資料（不阻塞首屏）
onMounted(() => {
  // 等商品列表載完後再背景載入下拉
  setTimeout(loadDropdowns, 100)
})

// dialog 開啟時若尚未載完，等待完成
watch(showDialog, (val) => {
  if (val) loadDropdowns()
})
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">商品管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增商品
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex flex-wrap gap-3">
        <el-input v-model="filterModelCode" placeholder="型號" clearable :disabled="loading" style="width: 200px" @keydown.enter.prevent="doSearch">
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-input
          v-model="filterNameSpec"
          placeholder="品名規格"
          clearable
          :disabled="loading"
          style="width: 220px"
          @keydown.enter.prevent="doSearch"
        >
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-select v-model="filterBrand" placeholder="品牌" clearable filterable :disabled="loading" style="width: 160px">
          <el-option v-for="b in productBrands" :key="b.id" :label="`${b.code} - ${b.name}`" :value="b.id" />
        </el-select>
        <el-select v-model="filterRecBrand" placeholder="對帳品牌" clearable filterable :disabled="loading" style="width: 160px">
          <el-option v-for="b in brands" :key="b.id" :label="`${b.code} - ${b.name}`" :value="b.id" />
        </el-select>
        <el-select
          v-model="filterVendor"
          placeholder="供應廠商"
          clearable
          filterable
          :filter-method="vendorFilterMethod"
          :disabled="loading"
          style="width: 180px"
          v-bind="vendorsBind"
          @visible-change="onVendorVisibleChange"
        >
          <el-option v-for="v in displayedVendors" :key="v.id" :label="`${v.code} ${v.name}`" :value="v.id" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>
      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="model_code" label="型號" width="130" sortable />
        <el-table-column prop="name_spec" label="品名規格" min-width="180" sortable />
        <el-table-column label="品牌" width="120">
          <template #default="{ row }">{{ row.product_brand?.name || '-' }}</template>
        </el-table-column>
        <el-table-column label="主要廠商" width="120">
          <template #default="{ row }">
            {{ row.product_vendors?.find((pv) => pv.is_primary)?.vendor?.name || row.product_vendors?.[0]?.vendor?.name || '-' }}
          </template>
        </el-table-column>
        <el-table-column prop="msrp" label="建議售價" width="110" align="right" />
        <el-table-column label="顯示" width="80">
          <template #default="{ row }">
            <el-tag :type="row.is_visible ? 'success' : 'info'" size="small">{{ row.is_visible ? '顯示' : '隱藏' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="260">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-button class="btn-gray" @click="openCopy(row)">複製</el-button>
            <el-button class="btn-danger" @click="handleDelete(row)">刪除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="mt-4 flex justify-end">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[50, 100, 200, 500]"
          layout="total, sizes, prev, pager, next"
          @current-change="handlePageChange"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <el-dialog v-model="showDialog" :title="dialogTitle" width="90vw" :close-on-click-modal="false" class="product-dialog">
      <!-- :key 綁 editingId:上/下筆切換時整個 form remount,等同視窗關閉重開的乾淨狀態 -->
      <el-form
        v-enter-next
        v-loading="dropdownLoading || dialogLoading"
        ref="formRef"
        :key="editingId || 'new'"
        :model="form"
        :rules="rules"
        label-width="110px"
        size="large"
        class="pf"
      >
        <!-- Row 1: 型號 / 幣別 / 建檔日 -->
        <div class="r3">
          <el-form-item label="型號" prop="model_code"
            ><el-input
              v-model="form.model_code"
              :disabled="!!editingId && !hasPermission('edit-master-code')"
              @input="form.model_code = ($event || '').toUpperCase()"
          /></el-form-item>
          <el-form-item label="幣別">
            <el-select v-model="form.currency" placeholder="請選擇" clearable filterable v-bind="currenciesBind">
              <el-option v-for="c in activeCurrencies" :key="c.id" :label="c.code" :value="c.code" />
            </el-select>
          </el-form-item>
          <el-form-item label="建檔日"
            ><span>{{ form.created_on_display }}</span></el-form-item
          >
        </div>
        <!-- Row 2: 品名規格 / 品牌 / 對帳品牌 -->
        <div class="r3">
          <el-form-item label="品名規格"><el-input v-model="form.name_spec" /></el-form-item>
          <el-form-item label="品牌">
            <el-select v-model="form.product_brand_id" placeholder="請選擇" clearable filterable
              ><el-option v-for="b in productBrands" :key="b.id" :label="`${b.code} - ${b.name}`" :value="b.id"
            /></el-select>
          </el-form-item>
          <el-form-item label="對帳品牌">
            <el-select v-model="form.brand_id" placeholder="請選擇" clearable filterable
              ><el-option v-for="b in brands" :key="b.id" :label="`${b.code} - ${b.name}`" :value="b.id"
            /></el-select>
          </el-form-item>
        </div>
        <!-- Row 3: 建議售價 / 批價(含稅) / 顯示方式 / 原幣價 -->
        <div class="r4">
          <el-form-item label="建議售價"><el-input v-model="form.msrp" /></el-form-item>
          <el-form-item label="批價">
            <div class="wholesale-wrap">
              <el-input v-model="form.wholesale_tax_incl" placeholder="含稅" />
              <span v-if="wholesaleNet" class="wholesale-hint">未稅: {{ wholesaleNet }}</span>
            </div>
          </el-form-item>
          <el-form-item label="顯示方式">
            <el-radio-group v-model="form.is_visible"
              ><el-radio :value="true">顯示</el-radio><el-radio :value="false">不顯示</el-radio></el-radio-group
            >
          </el-form-item>
          <el-form-item label="原幣價">
            <el-input v-model="form.original_price" />
          </el-form-item>
        </div>
        <!-- Row 4: 備註（獨立一行） -->
        <el-form-item label="備註"><el-input v-model="form.remark" /></el-form-item>
        <!-- Row 5: 鞋面 / 材質(內) / 包頭包邊 / 內裡 -->
        <div class="r4">
          <el-form-item label="鞋面">
            <el-select
              v-model="form.material_outer"
              placeholder="請選擇"
              clearable
              allow-create
              filterable
              @blur="confirmInput($event, 'material_outer')"
              ><el-option v-for="m in materialOptions.material_outer" :key="m.id" :label="m.name" :value="m.name"
            /></el-select>
          </el-form-item>
          <el-form-item label="材質(內)">
            <el-select
              v-model="form.material_inner"
              placeholder="請選擇"
              clearable
              allow-create
              filterable
              @blur="confirmInput($event, 'material_inner')"
              ><el-option v-for="m in materialOptions.material_inner" :key="m.id" :label="m.name" :value="m.name"
            /></el-select>
          </el-form-item>
          <el-form-item label="包頭包邊">
            <el-select v-model="form.toe_cap_trim" placeholder="請選擇" clearable allow-create filterable @blur="confirmInput($event, 'toe_cap_trim')"
              ><el-option v-for="m in materialOptions.toe_cap_trim" :key="m.id" :label="m.name" :value="m.name"
            /></el-select>
          </el-form-item>
        </div>
        <!-- Row 6: 內裡 / 鞋墊 / 大底 -->
        <div class="r3">
          <el-form-item label="內裡">
            <el-select v-model="form.lining" placeholder="請選擇" clearable allow-create filterable @blur="confirmInput($event, 'lining')"
              ><el-option v-for="m in materialOptions.lining" :key="m.id" :label="m.name" :value="m.name"
            /></el-select>
          </el-form-item>
          <el-form-item label="鞋墊">
            <el-select v-model="form.sock" placeholder="請選擇" clearable allow-create filterable @blur="confirmInput($event, 'sock')"
              ><el-option v-for="m in materialOptions.sock" :key="m.id" :label="m.name" :value="m.name"
            /></el-select>
          </el-form-item>
          <el-form-item label="大底">
            <el-select v-model="form.sole" placeholder="請選擇" clearable allow-create filterable @blur="confirmInput($event, 'sole')"
              ><el-option v-for="m in materialOptions.sole" :key="m.id" :label="m.name" :value="m.name"
            /></el-select>
          </el-form-item>
        </div>
        <!-- Row 7~8: 類別1~5 / 季別 / 尺碼1~3 -->
        <div class="r-cat">
          <div class="cat-left">
            <div class="r2">
              <el-form-item label="類別1" required
                ><el-select
                  :model-value="getCategoryValue(1)"
                  @update:model-value="setCategoryValue(1, $event)"
                  placeholder="請選擇"
                  clearable
                  filterable
                  ><el-option v-for="c in categoryLists[1]" :key="c.id" :label="`${c.code} - ${c.name}`" :value="c.id" /></el-select
              ></el-form-item>
              <el-form-item label="類別2"
                ><el-select
                  :model-value="getCategoryValue(2)"
                  @update:model-value="setCategoryValue(2, $event)"
                  placeholder="請選擇"
                  clearable
                  filterable
                  ><el-option v-for="c in categoryLists[2]" :key="c.id" :label="`${c.code} - ${c.name}`" :value="c.id" /></el-select
              ></el-form-item>
            </div>
            <div class="r2">
              <el-form-item label="類別3"
                ><el-select
                  :model-value="getCategoryValue(3)"
                  @update:model-value="setCategoryValue(3, $event)"
                  placeholder="請選擇"
                  clearable
                  filterable
                  ><el-option v-for="c in categoryLists[3]" :key="c.id" :label="`${c.code} - ${c.name}`" :value="c.id" /></el-select
              ></el-form-item>
              <el-form-item label="類別4"
                ><el-select
                  :model-value="getCategoryValue(4)"
                  @update:model-value="setCategoryValue(4, $event)"
                  placeholder="請選擇"
                  clearable
                  filterable
                  ><el-option v-for="c in categoryLists[4]" :key="c.id" :label="`${c.code} - ${c.name}`" :value="c.id" /></el-select
              ></el-form-item>
            </div>
            <div class="r2">
              <el-form-item label="類別5" required
                ><el-select
                  :model-value="getCategoryValue(5)"
                  @update:model-value="setCategoryValue(5, $event)"
                  placeholder="請選擇"
                  clearable
                  filterable
                  ><el-option v-for="c in categoryLists[5]" :key="c.id" :label="`${c.code} - ${c.name}`" :value="c.id" /></el-select
              ></el-form-item>
              <el-form-item label="季別"><el-input v-model="form.season" /></el-form-item>
            </div>
          </div>
          <div class="cat-right">
            <el-form-item label="尺1" required
              ><el-select v-model="form.size1_group_id" placeholder="尺碼組" clearable
                ><el-option v-for="sg in sizeGroups" :key="sg.id" :label="`${sg.code} - ${sg.name}`" :value="sg.id" /></el-select
            ></el-form-item>
            <el-form-item label="尺2"
              ><el-select v-model="form.size2_group_id" placeholder="尺碼組" clearable
                ><el-option v-for="sg in sizeGroups" :key="sg.id" :label="`${sg.code} - ${sg.name}`" :value="sg.id" /></el-select
            ></el-form-item>
            <el-form-item label="尺3"
              ><el-select v-model="form.size3_group_id" placeholder="尺碼組" clearable
                ><el-option v-for="sg in sizeGroups" :key="sg.id" :label="`${sg.code} - ${sg.name}`" :value="sg.id" /></el-select
            ></el-form-item>
          </div>
        </div>
        <!-- 廠商表格 + 圖片 -->
        <div class="bottom-row">
          <div class="bottom-left">
            <div class="section-title">
              <span>供應商 / 價格</span>
            </div>
            <el-table :data="form.product_vendors" border size="small" class="vendor-table">
              <el-table-column label="主要" width="45" align="center">
                <template #default="{ row }"
                  ><el-checkbox
                    v-model="row.is_primary"
                    @change="
                      (val) => {
                        if (val)
                          form.product_vendors.forEach((v) => {
                            if (v !== row) v.is_primary = false
                          })
                      }
                    "
                /></template>
              </el-table-column>
              <el-table-column label="供應商" min-width="200">
                <template #default="{ row }"
                  ><el-select
                    v-model="row.vendor_id"
                    placeholder="請選擇"
                    filterable
                    :filter-method="vendorFilterMethod"
                    v-bind="vendorsBind"
                    @visible-change="onVendorVisibleChange"
                    ><el-option v-for="v in dropdownVendors" :key="v.id" :label="`${v.code} ${v.name}`" :value="v.id" /></el-select
                ></template>
              </el-table-column>
              <el-table-column label="起始進價" width="110"
                ><template #default="{ row }"><el-input v-model="row.cost_start" /></template
              ></el-table-column>
              <el-table-column label="最後進價" width="110"
                ><template #default="{ row }"><el-input v-model="row.cost_last" /></template
              ></el-table-column>
              <el-table-column label="原幣價" width="110"
                ><template #default="{ row }"><el-input v-model.number="row.original_price" /></template
              ></el-table-column>
              <el-table-column width="50" align="center">
                <template #default="{ row }"><el-button link type="info" size="small" @click="clearVendorRow(row)">清除</el-button></template>
              </el-table-column>
            </el-table>
          </div>
          <div class="bottom-right">
            <div class="section-title"><span>商品圖片(1張)</span></div>
            <div class="img-area">
              <el-upload
                :auto-upload="false"
                :show-file-list="false"
                accept="image/*"
                :on-change="(file) => handleImageUpload(file)"
                drag
                class="img-upload"
              >
                <div v-if="form.image_url" class="img-preview" @click.stop>
                  <el-image
                    :src="imageProxyUrl(form.image_url)"
                    :preview-src-list="[imageProxyUrl(form.image_url)]"
                    :initial-index="0"
                    :zoom-rate="1.2"
                    :max-scale="3"
                    :min-scale="0.5"
                    preview-teleported
                    fit="cover"
                    style="width: 120px; height: 120px"
                  />
                </div>
                <div v-else class="img-placeholder">
                  <el-icon size="24"><Plus /></el-icon>
                  <span>點擊或拖曳上傳</span>
                </div>
              </el-upload>
              <el-button v-if="form.image_url" type="danger" text @click.stop="handleImageRemove">移除</el-button>
            </div>
          </div>
        </div>
      </el-form>
      <template #footer>
        <div class="flex items-center justify-between">
          <RowNavigator
            v-if="editingId"
            v-model="keepOpenAfterSave"
            :has-prev="hasPrev"
            :has-next="hasNext"
            :loading="dialogLoading"
            @prev="goPrev"
            @next="goNext"
          />
          <span v-else />
          <div class="flex gap-2">
            <el-button size="large" @click="showDialog = false">取消</el-button>
            <el-button v-if="!editingId" size="large" class="btn-gray" @click="submitFormAndCopy">儲存並複製</el-button>
            <el-button size="large" type="primary" @click="submitForm">{{ dialogTitle.includes('修改') ? '儲存' : '新增' }}</el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style>
.el-dialog.product-dialog {
  margin-top: 1vh !important;
  max-height: 98vh;
  display: flex;
  flex-direction: column;
}
.el-dialog.product-dialog .el-dialog__header {
  padding: 8px 20px 4px;
  margin: 0;
  flex-shrink: 0;
}
.el-dialog.product-dialog .el-dialog__body {
  padding: 6px 20px;
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}
.el-dialog.product-dialog .el-dialog__footer {
  padding: 4px 20px;
  flex-shrink: 0;
  background: transparent;
}
.pf .el-form-item {
  margin-bottom: 22px;
}
.pf .el-form-item__label {
  font-size: 15px;
  font-weight: 600;
}
/* 跟 crud-dialog 一樣 input/placeholder 用統一變數;Element Plus large size 會 hardcode 14px 要強制覆寫 */
.pf .el-input__inner,
.pf .el-input__inner::placeholder,
.pf .el-textarea__inner,
.pf .el-textarea__inner::placeholder,
.pf .el-range-input,
.pf .el-range-input::placeholder,
.pf .el-select__placeholder,
.pf .el-select-v2__placeholder {
  font-size: var(--calitor-form-input-size) !important;
}
/* form-item 內顯示用 span(如建檔日)也跟 input 同大 */
.pf .el-form-item__content span {
  font-size: var(--calitor-form-input-size);
}
.pf .r2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 16px;
}
.pf .r3 {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 0 16px;
}
.pf .r4 {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  gap: 0 16px;
}
.pf .r-cat {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 0 20px;
}
.pf .cat-right {
  display: flex;
  flex-direction: column;
}
.pf .bottom-row {
  display: grid;
  grid-template-columns: 3fr 2fr;
  gap: 0 16px;
  min-height: 300px;
  max-height: 600px;
}
.pf .bottom-left {
  min-width: 0;
  overflow: hidden;
}
.pf .bottom-right {
  min-width: 0;
}
.pf .section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: #606266;
  padding: 2px 0 1px;
  margin-top: 2px;
  border-top: 1px solid #ebeef5;
}
.pf .img-area {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 2px 0;
}
.pf .img-upload {
  cursor: pointer;
}
.pf .img-preview {
  width: 120px;
  height: 120px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  overflow: hidden;
}
.pf .img-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pf .img-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #909399;
  font-size: 12px;
  gap: 4px;
  padding: 20px;
}
.pf .el-upload-dragger {
  width: 120px;
  height: 120px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.pf .el-upload-dragger:hover {
  border-color: #409eff;
}
.pf .vendor-table :deep(th .cell) {
  font-size: 14px;
  font-weight: 600;
}
.pf .wholesale-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}
.pf .wholesale-hint {
  font-size: 14px;
  color: #e6a23c;
  white-space: nowrap;
}
</style>
