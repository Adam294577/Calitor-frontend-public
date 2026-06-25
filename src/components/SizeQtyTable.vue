<script setup>
import { searchProducts, searchPurchaseItems } from '@/api/purchase'
import { searchOrderItems, getShipmentHistoryQtyBatch } from '@/api/shipment'
import { getProductStocksBatch } from '@/api/product'
import { today as _today } from '@/utils/date'
import { useDebouncedFn } from '@/utils/debounce'
import { createRaceGuard } from '@/utils/raceGuard'
import { applyCurrencyCost } from '@/utils/costFormula'
import { buildStockMap } from '@/utils/sizeStock'
import { rowAmountTaxIncl } from '@/utils/shipmentMath'
import CostFormulaDialog from '@/components/CostFormulaDialog.vue'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  type: { type: String, default: 'purchase' },
  vendorId: { type: Number, default: null },
  brandId: { type: Number, default: null },
  customerId: { type: Number, default: null },
  shipStore: { type: String, default: '' },
  shippedMap: { type: Object, default: () => ({}) },
  deliveredMap: { type: Object, default: () => ({}) },
  // 跨單合計：此客戶/廠商對所有型號 (productID-sizeOptionID -> 未交量)
  customerOutstandingMap: { type: Object, default: () => ({}) },
  vendorOutstandingMap: { type: Object, default: () => ({}) },
  branchCustomers: { type: Array, default: () => [] },
  readonly: { type: Boolean, default: false },
  taxRate: { type: Number, default: 0 },
  taxMode: { type: Number, default: 2 }, // 1=含稅, 2=應稅
  // 出貨單異動代碼:3=出貨 4=退貨;type==='shipment' + shipmentMode===4 時,
  // 上方資訊列顯示「歷史出貨量」(該客戶 × 型號 淨出貨,= Σ|出貨| − Σ|退貨|)取代「現有庫存量」
  shipmentMode: { type: Number, default: 3 },
  // 編輯既有出貨單時排除自己,避免本單貢獻被計入歷史(目前 shipments.vue 尚未傳,先預留)
  excludeShipmentId: { type: Number, default: 0 },
  currencyCode: { type: String, default: '' }, // 採購單幣別（purchase type 用）
  currencies: { type: Array, default: () => [] }, // 幣別清單（用於成本公式 rate/extra 反查）
  purchaseDate: { type: String, default: '' }, // 採購日期（purchase type 用於預交日預設）
})

const emit = defineEmits(['update:modelValue', 'update:activeIndex'])

const typeColumns = {
  purchase: [
    { key: 'advice_price', label: '建議售價', type: 'number', width: 90 },
    { key: 'purchase_price', label: '進價', type: 'number', width: 90 },
    {
      key: 'supplement',
      label: '舖補',
      type: 'select',
      width: 90,
      options: [
        { value: 0, label: '' },
        { value: 1, label: '舖' },
        { value: 2, label: '補' },
      ],
    },
    { key: 'expected_date', label: '預交日', type: 'text', width: 140 },
    { key: '_deal_flag', label: '已交', type: 'readonly', width: 40 },
    {
      key: 'cancel_flag',
      label: '清除',
      type: 'select',
      width: 90,
      options: [
        { value: 1, label: '' },
        { value: 2, label: '停' },
      ],
    },
  ],
  stock: [
    { key: 'advice_price', label: '建議售價', type: 'number', width: 90 },
    { key: 'purchase_price', label: '進價', type: 'number', width: 90 },
  ],
  order: [
    { key: 'advice_price', label: '訂價', type: 'number', width: 90 },
    { key: 'order_price', label: '批價', type: 'number', width: 90 },
    {
      key: 'supplement',
      label: '舖補',
      type: 'select',
      width: 90,
      options: [
        { value: 1, label: '舖' },
        { value: 2, label: '補' },
      ],
    },
    { key: 'expected_date', label: '預交日', type: 'text', width: 140 },
    { key: '_deal_flag', label: '已交', type: 'readonly', width: 40 },
    {
      key: 'cancel_flag',
      label: '清除',
      type: 'select',
      width: 90,
      options: [
        { value: 1, label: '' },
        { value: 2, label: '停' },
      ],
    },
  ],
  shipment: [
    { key: 'sell_price', label: '建議售價', type: 'number', width: 90 },
    { key: 'ship_price', label: '批價', type: 'number', width: 110 },
    {
      key: 'supplement',
      label: '舖補',
      type: 'select',
      width: 90,
      options: [
        { value: 1, label: '舖' },
        { value: 2, label: '補' },
      ],
    },
  ],
  modify: [],
  'barcode-print': [{ key: 'advice_price', label: '建議售價', type: 'number', width: 90 }],
  transfer: [
    { key: 'unit_price', label: '單價', type: 'number', width: 90 },
    { key: 'dest_store', label: '調入庫點', type: 'branch_select', width: 160 },
    { key: 'item_confirmed', label: '確認', type: 'checkbox', width: 60 },
  ],
}

const extraColumns = computed(() => typeColumns[props.type] || [])

// stock/shipment type 顯示「數量」而非「合計」，且末尾多一欄「合計(金額)」
const totalHeader = computed(() => (['stock', 'shipment', 'transfer'].includes(props.type) ? '數量' : props.type === 'modify' ? '小計' : '合計'))
const showAmountCol = computed(() => ['stock', 'shipment', 'transfer'].includes(props.type))

function getRowAmount(item) {
  const priceKey = props.type === 'shipment' ? 'ship_price' : props.type === 'transfer' ? 'unit_price' : 'purchase_price'
  const qty = getRowTotal(item)
  const price = item[priceKey] || 0
  return Math.round(qty * price)
}

function getRowAmountTaxInc(item) {
  // 用 @/utils/shipmentMath 統一邏輯;wrapper 把 component getRowTotal(item) 注入到 row.qty 位置
  return rowAmountTaxIncl({ qty: getRowTotal(item), ship_price: item.ship_price }, props.taxMode, props.taxRate)
}

// === 編輯模式：每列獨立控制 ===
const editingRows = ref(new Set())

// 判斷該行是否已停貨（從 DB 載入時 cancel_flag >= 2）
function isItemStopped(item) {
  return !!item?._isStopped
}

function toggleEdit(idx) {
  const item = props.modelValue[idx]
  if (isItemStopped(item)) return // 已停貨的行不可進入編輯模式

  const s = new Set(editingRows.value)
  if (s.has(idx)) {
    s.delete(idx)
  } else {
    s.add(idx)
    // 確保已選商品在 options 中，避免 select 顯示 ID
    ensureProductInOptions(idx)
    // 進入編輯時同步 activeRow,讓未交量/庫存量表頭顯示對應列
    setActiveRow(idx)
  }
  editingRows.value = s
}

function ensureProductInOptions(idx) {
  const item = props.modelValue[idx]
  if (!item?._product) return
  const exists = productOptions.value.some((p) => p.id === item._product.id)
  if (!exists) {
    productOptions.value = [item._product, ...productOptions.value]
  }
}

function isEditing(idx) {
  return editingRows.value.has(idx)
}

// === 商品搜尋 ===
const productOptions = ref([])
const productLoading = ref(false)
const noProductsHint = ref(false)
const productListLoaded = ref(false)
const _orderItemsMap = ref({})
const _supplementInfoMap = ref({})

// 從 candidates 挑一筆未交可用的:product_id 相符、至少一個 size 還有未交量、未被其他 row 綁定
function pickOpenItem(candidates, qtyDoneMap, idKey, currentIndex, productId) {
  const usedIds = new Set(props.modelValue.map((r, i) => (i !== currentIndex ? r[idKey] : null)).filter(Boolean))
  for (const c of candidates) {
    if (c.product_id !== productId) continue
    if (usedIds.has(c.id)) continue
    const sizes = c.sizes || []
    if (!sizes.length) continue
    if (sizes.some((s) => (s.qty || 0) - (qtyDoneMap[`${c.id}-${s.size_option_id}`] || 0) > 0)) {
      return c
    }
  }
  return null
}

// 把 OrderItem 內容套到 row item(就地 mutate);呼叫者負責再 emit
// ship_price 一律從 canonical non_tax_price + 當前出貨單 taxMode 重算,
// 不能直接抄 oi.order_price — 訂貨單 tax_mode 與本次出貨 tax_mode 可能不同,
// 與後端 BarcodeParse 的 toDisplayPrice 行為對齊
function bindOrderItemOntoItem(item, oi, shipped, orderNoMap, product, taxMode, taxRate) {
  const groups = item._sizeGroups || []
  const targetGroup = (oi.size_group_id ? groups.find((g) => g.id === oi.size_group_id) : null) || groups[0] || null
  item.size_group_id = targetGroup?.id || item.size_group_id
  const options = targetGroup?.options || oi.size_group?.options || item._sizeOptions || []
  item._sizeOptions = options

  const sizeQty = {}
  for (const s of oi.sizes || []) {
    const key = `${oi.id}-${s.size_option_id}`
    sizeQty[s.size_option_id] = Math.max(0, (s.qty || 0) - (shipped[key] || 0))
  }
  options.forEach((o) => {
    if (!(o.id in sizeQty)) sizeQty[o.id] = 0
  })
  item._sizeQty = sizeQty
  item.sizes = options.map((o) => ({ size_option_id: o.id, qty: sizeQty[o.id] || 0 }))

  item.order_item_id = oi.id
  item._orderItemId = oi.id
  item._orderNo = orderNoMap?.[oi.order_id] || ''

  item.sell_price = oi.advice_price || product.msrp || 0
  const nonTax = oi.non_tax_price || 0
  const rate = taxRate || 0
  item.ship_price = taxMode === 1 ? Math.round(nonTax * (1 + rate / 100)) : nonTax
  item.discount = oi.discount || 0
  item.non_tax_price = nonTax
  item.supplement = oi.supplement || 1
}

function bindPurchaseItemOntoItem(item, pi, delivered, purchaseNoMap, purchaseCurrencyMap, product) {
  const groups = item._sizeGroups || []
  const targetGroup = (pi.size_group_id ? groups.find((g) => g.id === pi.size_group_id) : null) || groups[0] || null
  item.size_group_id = targetGroup?.id || item.size_group_id
  const options = targetGroup?.options || pi.size_group?.options || item._sizeOptions || []
  item._sizeOptions = options

  const sizeQty = {}
  for (const s of pi.sizes || []) {
    const key = `${pi.id}-${s.size_option_id}`
    sizeQty[s.size_option_id] = Math.max(0, (s.qty || 0) - (delivered[key] || 0))
  }
  options.forEach((o) => {
    if (!(o.id in sizeQty)) sizeQty[o.id] = 0
  })
  item._sizeQty = sizeQty
  item.sizes = options.map((o) => ({ size_option_id: o.id, qty: sizeQty[o.id] || 0 }))

  item.purchase_item_id = pi.id
  item._purchaseItemId = pi.id
  item._purchaseNo = purchaseNoMap?.[pi.purchase_id] || ''

  const currency = purchaseCurrencyMap?.[pi.purchase_id] || 'RMB'
  const needsConvert = currency === 'RMB'
  const rawPrice = pi.purchase_price || 0
  item.advice_price = pi.advice_price || product.msrp || 0
  // 從 source purchase 的幣別反查 currency master,套 rate/extra
  item.purchase_price = needsConvert ? applyCurrencyCost(findCurrencyByCode(currency), rawPrice) : rawPrice
  item.discount = pi.discount || 0
  item.non_tax_price = pi.non_tax_price || 0
}

// 商品篩選條件：order/shipment 用 customerId + shipStore，其他用 vendorId
const filterKey = computed(() => {
  if (props.type === 'order') return props.customerId && props.shipStore ? `${props.brandId || 'all'}-${props.customerId}-${props.shipStore}` : null
  if (props.type === 'shipment') return props.customerId && props.shipStore ? `${props.customerId}-${props.shipStore}` : null
  if (props.type === 'modify') return props.customerId || null
  if (props.type === 'transfer') return props.customerId && props.shipStore ? `${props.customerId}-${props.shipStore}` : null
  if (props.type === 'barcode-print') return 'all'
  return props.vendorId
})
const hasFilter = computed(() => !!filterKey.value)

// debounce 300ms 避免使用者快速切換 customer/shipStore 觸發多次 in-flight 重整;
// 透過後端批次端點 getProductStocksBatch 一次拿到所有已選商品的庫存。
watch(
  filterKey,
  useDebouncedFn(async () => {
    productOptions.value = []
    noProductsHint.value = false
    productListLoaded.value = false

    const needsStockRefresh = (['order', 'transfer'].includes(props.type) && props.shipStore) || (props.type === 'modify' && props.customerId)
    if (!needsStockRefresh || !props.modelValue.length) return
    const existingItems = props.modelValue.filter((i) => i.product_id)
    if (!existingItems.length) return

    const payload = { product_ids: existingItems.map((i) => i.product_id) }
    if (props.type === 'modify') {
      payload.customer_id = props.customerId
    } else {
      payload.store_code = props.shipStore
    }
    try {
      const res = await getProductStocksBatch(payload)
      const stocksByProduct = res.Data?.stocks || {}
      for (const item of existingItems) {
        const stocks = stocksByProduct[item.product_id] || stocksByProduct[String(item.product_id)] || []
        const { map, total } = buildStockMap(stocks)
        item._stockMap = map
        item._stockTotal = total
      }
    } catch {
      /* ignore */
    }
  }, 300),
)

// === 出貨單退貨模式:批次抓「歷史出貨量」(客戶 × 型號 淨出貨) ===
// 觸發條件:type==='shipment' && shipmentMode===4 && customerId 存在 && 至少一列有 product_id。
// 切回 shipmentMode===3 (出貨) 時,清空所有列的 _historyQtyMap,避免殘留。
const _historyGuard = createRaceGuard()
async function fetchHistoryForAllItems() {
  if (props.type !== 'shipment') return
  if (props.shipmentMode !== 4 || !props.customerId) return
  const items = props.modelValue || []
  const productIds = Array.from(new Set(items.map((i) => i.product_id).filter(Boolean)))
  if (!productIds.length) return
  const token = _historyGuard.next()
  try {
    const payload = { customer_id: props.customerId, product_ids: productIds }
    if (props.excludeShipmentId) payload.exclude_shipment_id = props.excludeShipmentId
    const res = await getShipmentHistoryQtyBatch(payload)
    if (!_historyGuard.isLatest(token)) return
    const historyMap = res.Data?.history_map || {}
    const next = items.map((it) => {
      if (!it.product_id) return it
      const m = historyMap[it.product_id] || historyMap[String(it.product_id)] || {}
      // 把字串 key 轉成 number key,跟 _sizeOptions[i].id 一致
      const numKeyMap = {}
      for (const k in m) numKeyMap[Number(k)] = m[k]
      return { ...it, _historyQtyMap: numKeyMap }
    })
    emit('update:modelValue', next)
  } catch {
    /* ignore */
  }
}
const _debouncedFetchHistory = useDebouncedFn(fetchHistoryForAllItems, 300)

watch(
  () => [props.type, props.shipmentMode, props.customerId, (props.modelValue || []).map((i) => i.product_id).join(',')],
  ([type, mode]) => {
    if (type === 'shipment' && mode === 4) {
      _debouncedFetchHistory()
    } else if (type === 'shipment' && mode === 3) {
      // 切回出貨,清掉殘留的歷史 map(避免使用者切回去後尺寸欄看起來像是在顯示歷史)
      const items = props.modelValue || []
      const hasHistory = items.some((i) => i._historyQtyMap)
      if (!hasHistory) return
      const next = items.map((it) => (it._historyQtyMap ? { ...it, _historyQtyMap: undefined } : it))
      emit('update:modelValue', next)
    }
  },
  { immediate: true },
)

const _productGuard = createRaceGuard()
async function fetchProducts(query = '') {
  const token = _productGuard.next()
  productLoading.value = true
  // 每次搜尋清空跨情境的輔助資料，避免殘留污染後續分支的判斷
  _supplementInfoMap.value = {}
  _orderItemsMap.value = {}
  try {
    // 統一走 searchProducts(搜尋全部商品)。出貨/進貨的未交單配對改在 onProductSelect 後 async 比對。
    const params = {}
    if (query) params.search = query
    if (props.type === 'transfer') {
      if (props.shipStore) params.store_code = props.shipStore
    } else if (props.type === 'barcode-print') {
      // 條碼列印：只用 search query，不限制廠商/客戶/庫點
    } else if (props.type === 'modify') {
      // 庫存調整：帶 customer_id 才會讓後端把該庫點的 size_stocks 掛回 product
      if (props.customerId) params.customer_id = props.customerId
    } else if (props.type === 'shipment') {
      // 出貨:用 store_code 帶入庫存上下文,不傳 vendor_id
      if (props.shipStore) params.store_code = props.shipStore
      // 帶 customer_id + order_context=1,讓後端回 supplement_info
      // (含 recent_non_tax_price:該客戶該型號最近一筆未取消訂貨明細的 non_tax_price,canonical 未稅基底)
      // 沒當前未交單時帶入此價,依 form.tax_mode 換算成 ship_price 顯示值
      if (props.customerId) {
        params.customer_id = props.customerId
        params.order_context = 1
      }
    } else {
      if (props.vendorId) params.vendor_id = props.vendorId
      if (props.brandId) {
        params.brand_id = props.brandId
        if (props.customerId) params.customer_id = props.customerId
      }
      if (props.shipStore) params.store_code = props.shipStore
      if (props.type === 'order' && props.customerId) {
        params.customer_id = props.customerId
        params.order_context = 1
      }
    }
    const res = await searchProducts(params)
    if (!_productGuard.isLatest(token)) return
    const data = res.Data
    if (data && data.products) {
      productOptions.value = data.products || []
      _orderItemsMap.value = data.order_items || {}
      _supplementInfoMap.value = data.supplement_info || {}
    } else {
      productOptions.value = data || []
      _orderItemsMap.value = {}
      _supplementInfoMap.value = {}
    }
    if (!query) {
      productListLoaded.value = true
      if (!productOptions.value.length && hasFilter.value) noProductsHint.value = true
    }
    if (productOptions.value.length) noProductsHint.value = false
  } catch {
    if (_productGuard.isLatest(token)) productOptions.value = []
  } finally {
    if (_productGuard.isLatest(token)) productLoading.value = false
  }
}

const searchProduct = useDebouncedFn((query) => {
  if (!query && productListLoaded.value) return
  fetchProducts(query)
}, 300)

function onProductFocus() {
  if (!productListLoaded.value) fetchProducts()
}

// 選項只剩 1 個時，Enter 自動替換（Element Plus 在 model-value 已設而被過濾掉時
// hoverIndex 無法對應到選項，預設 Enter 不會觸發，故在此顯式處理）
function onProductEnter(index) {
  if (productLoading.value) return
  if (productOptions.value.length !== 1) return
  const current = props.modelValue[index]
  const opt = productOptions.value[0]
  if (current?.product_id === opt.id) return
  onProductSelect(index, opt.id)
}

// === 尺碼計算：表頭跟著 active row 切換，無 active 時取最多的那組 ===
const headerSizeOptions = computed(() => {
  // 有 active row 時用它的尺碼組
  if (activeRow.value !== null) {
    const item = props.modelValue[activeRow.value]
    if (item?._sizeOptions?.length) return item._sizeOptions
  }
  // fallback：取最多尺碼的那組
  let best = []
  for (const item of props.modelValue) {
    if ((item._sizeOptions?.length || 0) > best.length) {
      best = item._sizeOptions
    }
  }
  return best
})

// 固定格子數：取所有 item 中最多尺碼數量，不因 active row 切換而變動
// 所有 type 預設至少 17 格(比照舊系統 ModifyNum1~17),讓使用者選商品前就先看到尺碼欄表頭。
const FIXED_MIN_SIZE_COLS = 17
const maxSizeCount = computed(() => {
  let max = 0
  for (const item of props.modelValue) {
    if ((item._sizeOptions?.length || 0) > max) max = item._sizeOptions.length
  }
  return Math.max(max, headerSizeOptions.value.length, FIXED_MIN_SIZE_COLS)
})

// === 列操作 ===
function addRow() {
  const items = [...props.modelValue]
  const newIdx = items.length
  const row = {
    product_id: null,
    size_group_id: null,
    item_order: newIdx,
    advice_price: 0,
    discount: 0,
    purchase_price: 0,
    non_tax_price: 0,
    supplement: ['order', 'shipment'].includes(props.type) ? 1 : 0,
    expected_date: props.type === 'order' ? _today() : props.type === 'purchase' ? props.purchaseDate || '' : '',
    order_price: 0,
    sell_price: 0,
    ship_price: 0,
    ship_cost: 0,
    client_good_id: '',
    cancel_flag: 1,
    sizes: [],
    _sizeOptions: [],
    _product: null,
    _sizeQty: {},
  }
  items.push(row)
  emit('update:modelValue', items)
  // 新增列自動進入編輯模式
  const s = new Set(editingRows.value)
  s.add(newIdx)
  editingRows.value = s
  // 同步 activeRow,讓未交量/庫存量表頭顯示對應列
  setActiveRow(newIdx)
}

async function removeRow(index) {
  const item = props.modelValue[index]
  // 從未選過商品的新增空列直接刪,不問;有 _product 才彈確認
  if (item?._product) {
    try {
      await ElMessageBox.confirm(`確定要刪除「${item._product.model_code}」嗎？`, '確認刪除', { type: 'warning' })
    } catch {
      return
    }
  }

  const items = [...props.modelValue]
  items.splice(index, 1)
  items.forEach((it, i) => {
    it.item_order = i
  })
  const s = new Set()
  for (const i of editingRows.value) {
    if (i < index) s.add(i)
    else if (i > index) s.add(i - 1)
  }
  editingRows.value = s
  if (activeRow.value === index) {
    activeRow.value = null
    emit('update:activeIndex', null)
  } else if (activeRow.value > index) {
    activeRow.value--
    emit('update:activeIndex', activeRow.value)
  }
  emit('update:modelValue', items)
}

async function onProductSelect(index, productId) {
  const product = productOptions.value.find((p) => p.id === productId)
  if (!product) return

  // 同型號可重複選:一列綁訂貨單、另一列自由出貨是合法情境;由 autoBind 的 usedIds 過濾避免重複綁同一筆未交
  const items = [...props.modelValue]
  const item = { ...items[index] }
  item.product_id = product.id
  item._product = product

  // 收集可用尺碼組
  const groups = []
  if (product.size1_group) groups.push(product.size1_group)
  if (product.size2_group) groups.push(product.size2_group)
  if (product.size3_group) groups.push(product.size3_group)
  item._sizeGroups = groups

  // 預設選第一組
  const defaultGroup = groups[0] || null
  item.size_group_id = defaultGroup?.id || null
  const options = defaultGroup?.options || []
  item._sizeOptions = options
  item._sizeQty = {}
  options.forEach((o) => {
    item._sizeQty[o.id] = 0
  })
  item.sizes = options.map((o) => ({ size_option_id: o.id, qty: 0 }))

  // 商品顏色 (category_type=5)
  const cat5Map = (product.category_maps || []).find((m) => m.category_type === 5)
  item._colorName = cat5Map?.category5?.name || ''

  // 庫存 (size_stocks)
  const stockMap = {}
  let stockTotal = 0
  for (const ss of product.size_stocks || []) {
    stockMap[ss.size_option_id] = (stockMap[ss.size_option_id] || 0) + ss.qty
    stockTotal += ss.qty
  }
  item._stockMap = stockMap
  item._stockTotal = stockTotal

  item.advice_price = product.msrp || 0
  if (props.type === 'order' || props.type === 'shipment') {
    // 訂貨/出貨自動帶價:
    // - 舖/補:依客戶×型號的訂貨歷史(has_order_history),訂過 → 補(2)
    // - non_tax_price (canonical 未稅基底):有歷史用 recent_non_tax_price,無歷史用 product.wholesale
    // - 顯示單價(order_price / ship_price):依 form.tax_mode 換算
    //   含稅模式(taxMode=1) + 無歷史 + product.wholesale_tax_incl>0 → 直接用 wholesale_tax_incl
    //   (尊重使用者建檔,避免 wholesale*(1+rate) 與輸入因四捨五入差 1 元)
    //   其他含稅情境 → round(non_tax_price * (1 + taxRate/100))
    //   應稅模式(taxMode=2) → 顯示單價 = non_tax_price
    const info = _supplementInfoMap.value[product.id] || {}
    const hasHistory = info.recent_non_tax_price > 0
    const isTaxIncl = props.taxMode === 1
    const rate = props.taxRate || 0
    // canonical 未稅基底:歷史最近一筆 > 建檔批價(未稅) > 從含稅批價反推
    let baseNonTax
    if (hasHistory) {
      baseNonTax = info.recent_non_tax_price
    } else if (product.wholesale > 0) {
      baseNonTax = product.wholesale
    } else if (product.wholesale_tax_incl > 0 && rate > 0) {
      baseNonTax = Math.round(product.wholesale_tax_incl / (1 + rate / 100))
    } else {
      baseNonTax = 0
    }
    let displayPrice
    if (isTaxIncl) {
      if (!hasHistory && product.wholesale_tax_incl > 0) {
        displayPrice = product.wholesale_tax_incl
      } else {
        displayPrice = Math.round(baseNonTax * (1 + rate / 100))
      }
    } else {
      displayPrice = baseNonTax
    }
    item.non_tax_price = baseNonTax
    item.supplement = info.has_order_history ? 2 : 1
    if (props.type === 'order') {
      item.order_price = displayPrice
      item.discount = item.advice_price > 0 ? Math.round((item.non_tax_price / item.advice_price) * 1000) / 10 : 0
      item.expected_date = _today()
    } else {
      // shipment
      item.sell_price = product.msrp || 0
      item.ship_price = displayPrice
      // 當前未交訂貨單命中時,autoBindOrderItem 會覆寫
    }
  } else {
    // 採購/進貨:採購單記原幣價(RMB 直接用)、進貨單一律以 RMB 預設套公式轉 TWD。
    // 進貨手動加商品時不依 product.currency(那只是商品 metadata),而是固定用預設 RMB;
    // 從採購單拋轉(autoBindPurchaseItem)走另一條路徑用 purchase 表頭幣別。
    // 原幣價優先取 product_vendors[0].original_price(該廠商設定,API 已依 vendor_id 過濾),
    // 為 0/空才 fallback 到 product.original_price(商品主檔)。
    const vendorOriginal = Number(product.product_vendors?.[0]?.original_price) || 0
    const originalPrice = vendorOriginal > 0 ? vendorOriginal : product.original_price || 0
    const codeForRow = props.type === 'stock' ? 'RMB' : props.currencyCode
    const needConvert = props.type === 'stock' ? true : !!codeForRow && codeForRow !== 'RMB'
    item.purchase_price = needConvert ? applyCurrencyCost(findCurrencyByCode(codeForRow), originalPrice) : originalPrice
    if (product.product_vendors?.length) {
      item.discount = product.product_vendors[0].cost_discount || 0
    }
  }

  // 切換型號:先清掉前一型號殘留的關聯單綁定,
  // 避免 autoBindXxx 找不到新型號未交單時舊 id/單號殘留導致扣錯未交。
  item.order_item_id = null
  item._orderItemId = null
  item._orderNo = ''
  item.purchase_item_id = null
  item._purchaseItemId = null
  item._purchaseNo = ''

  items[index] = item
  emit('update:modelValue', items)
  focusFirstSizeInput(index)

  // 出貨/進貨:select 後打 API 比對該客戶/廠商的未交單,有則覆寫未交量+批價+綁單號
  if (props.type === 'shipment' && props.customerId) {
    autoBindOrderItem(index, product)
  } else if (props.type === 'stock' && props.vendorId) {
    autoBindPurchaseItem(index, product)
  }
}

// 出貨:select 後打 API 比對該客戶的未交訂貨單,有則綁定 + 帶入未交量/批價/單號。
// await 之後 props.modelValue 已更新,race check 用 product_id 比對是安全的。
async function autoBindOrderItem(index, product) {
  try {
    const res = await searchOrderItems({ customer_id: props.customerId, search: product.model_code })
    const data = res.Data || {}
    const oi = pickOpenItem(data.items || [], data.shipped || {}, '_orderItemId', index, product.id)
    if (!oi) return
    const items = [...props.modelValue]
    const item = { ...items[index] }
    if (item.product_id !== product.id) return // race: 該列已被改成別的商品
    bindOrderItemOntoItem(item, oi, data.shipped || {}, data.order_no_map || {}, product, props.taxMode, props.taxRate)
    items[index] = item
    emit('update:modelValue', items)
  } catch {
    // 失敗就保留原狀(自由出貨)
  }
}

async function autoBindPurchaseItem(index, product) {
  try {
    const params = { vendor_id: props.vendorId, search: product.model_code }
    if (props.customerId) params.customer_id = props.customerId
    const res = await searchPurchaseItems(params)
    const data = res.Data || {}
    const pi = pickOpenItem(data.items || [], data.delivered || {}, '_purchaseItemId', index, product.id)
    if (!pi) return
    const items = [...props.modelValue]
    const item = { ...items[index] }
    if (item.product_id !== product.id) return
    bindPurchaseItemOntoItem(item, pi, data.delivered || {}, data.purchase_no_map || {}, data.purchase_currency_map || {}, product)
    items[index] = item
    emit('update:modelValue', items)
  } catch {
    // 失敗保留原狀
  }
}

function onSizeGroupChange(index, groupId) {
  const items = [...props.modelValue]
  const item = { ...items[index] }
  const group = (item._sizeGroups || []).find((g) => g.id === groupId)
  if (!group) return

  item.size_group_id = group.id
  const options = group.options || []
  item._sizeOptions = options
  item._sizeQty = {}
  options.forEach((o) => {
    item._sizeQty[o.id] = 0
  })
  item.sizes = options.map((o) => ({ size_option_id: o.id, qty: 0 }))

  items[index] = item
  emit('update:modelValue', items)
}

function onQtyChange(itemIndex, sizeOptionId, val) {
  // 使用者開始輸入,清掉「選完商品 auto-focus」的一次性 Enter 抑制旗標
  _suppressNextSizeEnter.value = false
  const items = [...props.modelValue]
  const item = { ...items[itemIndex] }
  item._sizeQty = { ...item._sizeQty, [sizeOptionId]: val || 0 }
  item.sizes = (item._sizeOptions || []).map((o) => ({
    size_option_id: o.id,
    qty: item._sizeQty[o.id] || 0,
  }))
  items[itemIndex] = item
  emit('update:modelValue', items)
}

function onExtraChange(itemIndex, key, val) {
  const items = [...props.modelValue]
  const next = { ...items[itemIndex], [key]: val }
  // 連動 non_tax_price:使用者改 order_price/ship_price 時,以稅模式公式重算非稅單價,
  // 避免 form state 殘留 addRow 帶入的 wholesale 快照與 order_price/ship_price 脫鉤,
  // 與後端 services/pricing/non_tax.go ResolveNonTaxPrice 公式對齊。
  if ((props.type === 'order' && key === 'order_price') || (props.type === 'shipment' && key === 'ship_price')) {
    const display = Number(val) || 0
    if (display > 0) {
      const rate = props.taxRate || 0
      next.non_tax_price = props.taxMode === 1 && rate > 0 ? Math.round(display / (1 + rate / 100)) : display
    }
  }
  items[itemIndex] = next
  emit('update:modelValue', items)
}

function getBranchLabel(branchCode) {
  if (!branchCode) return ''
  const bc = props.branchCustomers.find((c) => c.branch_code === branchCode)
  return bc ? `${bc.code} ${bc.short_name || bc.name}` : branchCode
}

function getRowTotal(item) {
  if (!item._sizeQty) return 0
  return Object.values(item._sizeQty).reduce((sum, q) => sum + (q || 0), 0)
}

// === 已交旗標計算（order / purchase type）===
// order: shippedMap key "orderItemId-sizeOptionId" → qty
// purchase: deliveredMap key "purchaseItemId-sizeOptionId" → qty
function getDealFlag(item) {
  const sizes = item.sizes || []
  if (!sizes.length) return ''

  const itemKey = props.type === 'purchase' ? item._purchaseItemId : item._orderItemId
  const qtyMap = props.type === 'purchase' ? props.deliveredMap : props.shippedMap
  if (!itemKey || !qtyMap) return ''

  let anyDone = false
  let allDone = true
  for (const s of sizes) {
    if (s.qty <= 0) continue
    const key = `${itemKey}-${s.size_option_id}`
    const done = qtyMap[key] || 0
    if (done > 0) anyDone = true
    if (done < s.qty) allDone = false
  }
  if (!anyDone) return ''
  return allDone ? '*' : '-'
}

// === 未交量計算 ===
// 顯示值 = 後端 map（已排除本單） + 當前 form 內所有列同型號同尺寸量
// 後端排除自己 + 前端疊加 form 量 → 對「新增 / 編輯 / 即時輸入」皆能即時反映

// form 內所有列同 productID 同 sizeOptionID 的累計量；停的列(_isStopped 或 cancel_flag>=2)排除
// 不用 computed,直接 inline 計算,避免任何快取/追蹤邊角案例
function getFormContribution(productId, sizeOptionId) {
  let total = 0
  const items = props.modelValue || []
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (!it) continue
    const pid = it._product?.id || it.product_id
    if (pid !== productId) continue
    if (it._isStopped) continue
    if ((it.cancel_flag || 0) >= 2) continue
    const sizes = Array.isArray(it.sizes) ? it.sizes : []
    for (let j = 0; j < sizes.length; j++) {
      const s = sizes[j]
      if (s && s.size_option_id === sizeOptionId) {
        total += s.qty || 0
      }
    }
  }
  return total
}

function getUnshippedQty(item, sizeOptionId) {
  const productId = item._product?.id || item.product_id
  if (!productId) return 0
  const k = `${productId}-${sizeOptionId}`
  return (props.customerOutstandingMap?.[k] || 0) + getFormContribution(productId, sizeOptionId)
}

function getUndeliveredQty(item, sizeOptionId) {
  const productId = item._product?.id || item.product_id
  if (!productId) return 0
  const k = `${productId}-${sizeOptionId}`
  return (props.vendorOutstandingMap?.[k] || 0) + getFormContribution(productId, sizeOptionId)
}

// === Enter 跳轉下一個 input ===
// 選完商品 auto-focus 第一格時 arm,A 的 keyup 看到就跳過一次。原因:
// 使用者按 Enter 選 option 的「同一顆 Enter」會在 keydown 階段選定+nextTick 把 focus
// 推到 A,然後 keyup 在 A 觸發,被 A 的 @keyup.enter 當成新 Enter 又跳到 B,變成跳兩格。
const _suppressNextSizeEnter = ref(false)

function onSizeEnter(e) {
  if (_suppressNextSizeEnter.value) {
    _suppressNextSizeEnter.value = false
    return
  }
  focusNext(e)
}

function focusNext(e) {
  const table = e.target.closest('table')
  if (!table) return
  const currentSeq = parseInt(e.target.dataset.seq)
  const currentRow = Math.floor(currentSeq / 1000)
  const inputs = Array.from(table.querySelectorAll('input[data-seq]'))
  const next = inputs.find((el) => parseInt(el.dataset.seq) > currentSeq)

  if (next) {
    const nextRow = Math.floor(parseInt(next.dataset.seq) / 1000)
    // 跨列了，先結束當前列編輯
    if (nextRow !== currentRow) {
      const s = new Set(editingRows.value)
      s.delete(currentRow)
      editingRows.value = s
    }
    next.focus()
    next.select()
  } else {
    // 最後一個 input，結束該列編輯
    const s = new Set(editingRows.value)
    s.delete(currentRow)
    editingRows.value = s
    e.target.blur()
  }
}

// 計算全域序號：row * 1000 + col（確保跨列排序正確）
function inputSeq(row, col) {
  return row * 1000 + col
}

// 商品選中後聚焦該列第一個尺碼輸入框
function focusFirstSizeInput(rowIdx) {
  nextTick(() => {
    const seq = inputSeq(rowIdx, 0)
    const input = document.querySelector(`input.size-input[data-seq="${seq}"]`)
    if (input) {
      input.focus()
      input.select()
      _suppressNextSizeEnter.value = true
    }
  })
}

// === 摘要展開：點型號切換 ===
const activeRow = ref(null)

function toggleSummary(idx, event) {
  // 點輸入框 / select / 按鈕 不展開摘要,避免使用者只是要編輯儲存格時被打斷
  if (event) {
    const t = event.target
    if (t.closest('input, textarea, select, .el-select, .el-input, .el-input-number, button, .el-button')) {
      return
    }
  }
  setActiveRow(idx)
}

// focus/click 進入某列就同步 activeRow,讓未交量/庫存量表頭跟著切換
function setActiveRow(idx) {
  if (activeRow.value === idx) return
  activeRow.value = idx
  emit('update:activeIndex', idx)
}

// === 成本公式 F2 快捷鍵 ===
const showCostFormula = ref(false)
const costFormulaRowIndex = ref(null)
const costFormulaPrice = ref(0)

const costPriceKeys = ['purchase_price', 'order_price', 'ship_price']
const costFormulaColKey = ref('purchase_price')

function findCurrencyByCode(code) {
  if (!code) return null
  return props.currencies.find((c) => c.code === code) || null
}
const currentCurrency = computed(() => findCurrencyByCode(props.currencyCode))

function onExtraKeydown(e, idx, colKey) {
  if (costPriceKeys.includes(colKey) && e.key === 'F2') {
    e.preventDefault()
    costFormulaRowIndex.value = idx
    costFormulaColKey.value = colKey
    costFormulaPrice.value = props.modelValue[idx]?.[colKey] || 0
    showCostFormula.value = true
  }
}

function onCostFormulaConfirm({ result }) {
  if (costFormulaRowIndex.value === null) return
  onExtraChange(costFormulaRowIndex.value, costFormulaColKey.value, result)
}

const NO_PRODUCTS_HINTS = {
  order: '此對帳品牌尚無關聯商品。',
  shipment: '此客戶尚無訂貨商品。',
  modify: '尚無可調整的商品。',
  transfer: '尚無可調撥的商品。',
  'barcode-print': '查無商品，請輸入型號搜尋。',
}
const DEFAULT_NO_PRODUCTS_HINT = '此廠商尚未建立關聯商品，請先至商品管理新增廠商關聯。'
</script>

<template>
  <div class="size-qty-table">
    <el-alert v-if="noProductsHint" type="warning" :closable="false" style="margin-bottom: 8px">
      {{ NO_PRODUCTS_HINTS[type] || DEFAULT_NO_PRODUCTS_HINT }}
    </el-alert>
    <div class="table-wrapper">
      <table>
        <thead>
          <tr>
            <th class="col-action" v-if="!readonly">&nbsp;</th>
            <th class="col-model">型號</th>
            <th class="col-size-group">碼</th>
            <th v-for="si in maxSizeCount" :key="'sh-' + si" class="col-size">
              {{ headerSizeOptions[si - 1]?.code || headerSizeOptions[si - 1]?.label || '' }}
            </th>
            <th class="col-total">{{ totalHeader }}</th>
            <th v-for="col in extraColumns" :key="col.key" class="col-extra" :style="{ width: col.width + 'px' }">
              <el-tooltip v-if="['purchase_price', 'order_price', 'ship_price'].includes(col.key)" content="按 F2 開啟成本轉換計算" placement="top">
                <span>{{ col.label }}</span>
              </el-tooltip>
              <span v-else>{{ col.label }}</span>
            </th>
            <th v-if="showAmountCol" class="col-amount">合計</th>
          </tr>
          <!-- 訂貨/採購未交量 / 現有庫存量 -->
          <template
            v-if="
              ['order', 'shipment', 'transfer', 'purchase', 'modify'].includes(type) &&
              activeRow !== null &&
              modelValue[activeRow]?._sizeOptions?.length
            "
          >
            <!-- 訂貨未交量（僅 order type 顯示） -->
            <tr v-if="type === 'order'" class="row-info-header">
              <th v-if="!readonly" class="col-action"></th>
              <th class="col-model">訂貨未交量</th>
              <th class="col-size-group"></th>
              <td v-for="si in maxSizeCount" :key="'unship-' + si" class="col-size info-cell">
                <template v-if="modelValue[activeRow]._sizeOptions?.[si - 1]">
                  {{ getUnshippedQty(modelValue[activeRow], modelValue[activeRow]._sizeOptions[si - 1].id) }}
                </template>
              </td>
              <td class="col-total"></td>
              <td v-for="col in extraColumns" :key="'unship-ex-' + col.key" class="col-extra"></td>
              <td v-if="showAmountCol" class="col-amount"></td>
            </tr>
            <!-- 採購未交量（僅 purchase type 顯示） -->
            <tr v-if="type === 'purchase'" class="row-info-header">
              <th v-if="!readonly" class="col-action"></th>
              <th class="col-model">採購未交量</th>
              <th class="col-size-group"></th>
              <td v-for="si in maxSizeCount" :key="'undel-' + si" class="col-size info-cell">
                <template v-if="modelValue[activeRow]._sizeOptions?.[si - 1]">
                  {{ getUndeliveredQty(modelValue[activeRow], modelValue[activeRow]._sizeOptions[si - 1].id) }}
                </template>
              </td>
              <td class="col-total"></td>
              <td v-for="col in extraColumns" :key="'undel-ex-' + col.key" class="col-extra"></td>
              <td v-if="showAmountCol" class="col-amount"></td>
            </tr>
            <!-- 歷史出貨量（僅 type=shipment + shipmentMode=4 退貨時顯示,完全取代「現有庫存量」） -->
            <tr v-if="type === 'shipment' && shipmentMode === 4" class="row-info-header">
              <th v-if="!readonly" class="col-action"></th>
              <th class="col-model">歷史出貨量</th>
              <th class="col-size-group"></th>
              <td v-for="si in maxSizeCount" :key="'history-' + si" class="col-size info-cell">
                <template v-if="modelValue[activeRow]._sizeOptions?.[si - 1]">
                  {{ modelValue[activeRow]._historyQtyMap?.[modelValue[activeRow]._sizeOptions[si - 1].id] || 0 }}
                </template>
              </td>
              <td class="col-total"></td>
              <td v-for="col in extraColumns" :key="'history-ex-' + col.key" class="col-extra"></td>
              <td v-if="showAmountCol" class="col-amount"></td>
            </tr>
            <!-- 現有庫存量（shipment(出貨) / transfer / order+shipStore / modify 顯示；purchase / shipment 退貨 不顯示） -->
            <tr
              v-else-if="(type === 'shipment' && shipmentMode !== 4) || type === 'transfer' || type === 'modify' || (type === 'order' && shipStore)"
              class="row-info-header"
            >
              <th v-if="!readonly" class="col-action"></th>
              <th class="col-model">現有庫存量</th>
              <th class="col-size-group"></th>
              <td v-for="si in maxSizeCount" :key="'stock-' + si" class="col-size info-cell">
                <template v-if="modelValue[activeRow]._sizeOptions?.[si - 1]">
                  {{ modelValue[activeRow]._stockMap?.[modelValue[activeRow]._sizeOptions[si - 1].id] || 0 }}
                </template>
              </td>
              <td class="col-total"></td>
              <td v-for="col in extraColumns" :key="'stock-ex-' + col.key" class="col-extra"></td>
              <td v-if="showAmountCol" class="col-amount"></td>
            </tr>
          </template>
        </thead>
        <tbody>
          <template v-for="(item, idx) in modelValue" :key="idx">
            <tr
              :class="{ 'row-editing': isEditing(idx), 'row-active': activeRow === idx }"
              @click="toggleSummary(idx, $event)"
              @focusin="setActiveRow(idx)"
              class="row-clickable"
            >
              <!-- 操作欄：編輯/完成 + 刪除 -->
              <td class="col-action" v-if="!readonly">
                <div class="action-btns" v-if="!isItemStopped(item)">
                  <el-button :type="isEditing(idx) ? 'success' : 'primary'" link @click="toggleEdit(idx)" :title="isEditing(idx) ? '完成' : '編輯'">
                    <el-icon :size="20"><Check v-if="isEditing(idx)" /><EditPen v-else /></el-icon>
                  </el-button>
                  <el-button type="danger" link @click="removeRow(idx)" title="刪除">
                    <el-icon :size="20"><Close /></el-icon>
                  </el-button>
                </div>
              </td>

              <!-- 型號 -->
              <td class="col-model">
                <template v-if="isEditing(idx) && !readonly">
                  <!-- 統一搜尋全部商品；出貨/進貨選定後 async 比對未交單自動帶入 -->
                  <el-select
                    :model-value="item.product_id"
                    filterable
                    remote
                    :remote-method="searchProduct"
                    :loading="productLoading"
                    :disabled="!hasFilter"
                    :placeholder="
                      hasFilter
                        ? '搜尋型號'
                        : type === 'order' || type === 'shipment'
                          ? '請先選客戶和庫點'
                          : type === 'modify' || type === 'transfer'
                            ? '請先選調出庫點'
                            : type === 'barcode-print'
                              ? '搜尋型號'
                              : '請先選廠商'
                    "
                    style="min-width: 200px; width: 100%"
                    @focus="onProductFocus"
                    @change="(val) => onProductSelect(idx, val)"
                    @keyup.enter.stop="onProductEnter(idx)"
                  >
                    <el-option v-for="p in productOptions" :key="p.id" :label="p.model_code" :value="p.id">
                      <span>{{ p.model_code }}</span>
                      <span style="color: #999; margin-left: 8px">{{ p.name_spec }}</span>
                    </el-option>
                  </el-select>
                </template>
                <span v-else class="cell-model-text">
                  {{ item._product?.model_code || '-' }}
                </span>
              </td>

              <!-- 碼 -->
              <td class="col-size-group">
                <template v-if="isEditing(idx) && !readonly && item._sizeGroups?.length > 1">
                  <el-select :model-value="item.size_group_id" size="small" style="width: 60px" @change="(val) => onSizeGroupChange(idx, val)">
                    <el-option v-for="g in item._sizeGroups" :key="g.id" :label="g.code" :value="g.id" />
                  </el-select>
                </template>
                <span v-else>
                  {{ (item._sizeGroups || []).find((g) => g.id === item.size_group_id)?.code || '' }}
                </span>
              </td>

              <!-- 尺碼數量（每行按自己 _sizeOptions 的順序填入固定格位） -->
              <td v-for="si in maxSizeCount" :key="'sq-' + idx + '-' + si" class="col-size">
                <template v-if="item._sizeOptions && item._sizeOptions[si - 1]">
                  <input
                    v-if="isEditing(idx) && !readonly"
                    type="number"
                    :min="type === 'modify' ? undefined : 0"
                    class="size-input"
                    :data-seq="inputSeq(idx, si - 1)"
                    :value="item._sizeQty?.[item._sizeOptions[si - 1].id] || ''"
                    @input="(e) => onQtyChange(idx, item._sizeOptions[si - 1].id, parseInt(e.target.value) || 0)"
                    @keyup.enter.stop.prevent="onSizeEnter($event)"
                  />
                  <span v-else class="cell-text">
                    {{ item._sizeQty?.[item._sizeOptions[si - 1].id] || '' }}
                  </span>
                </template>
              </td>

              <!-- 合計 -->
              <td class="col-total">{{ getRowTotal(item) }}</td>

              <!-- 額外欄位 -->
              <td v-for="col in extraColumns" :key="col.key + '-' + idx" class="col-extra">
                <template v-if="col.type === 'readonly'">
                  <span
                    class="cell-text"
                    :class="{
                      'deal-flag-full': col.key === '_deal_flag' && getDealFlag(item) === '*',
                      'deal-flag-partial': col.key === '_deal_flag' && getDealFlag(item) === '-',
                    }"
                  >
                    <template v-if="col.key === '_deal_flag'">{{ getDealFlag(item) }}</template>
                    <template v-else>{{ item[col.key] || '' }}</template>
                  </span>
                </template>
                <template v-else-if="col.type === 'checkbox'">
                  <el-checkbox v-if="!readonly" :model-value="!!item[col.key]" @change="(val) => onExtraChange(idx, col.key, val)" />
                  <span v-else class="cell-text">{{ item[col.key] ? '*' : '' }}</span>
                </template>
                <template v-else-if="col.type === 'branch_select'">
                  <el-select
                    v-if="!readonly"
                    :model-value="item[col.key] || ''"
                    size="small"
                    style="min-width: 140px; width: 100%"
                    filterable
                    placeholder="庫點"
                    @change="(val) => onExtraChange(idx, col.key, val)"
                  >
                    <el-option v-for="bc in branchCustomers" :key="bc.id" :label="`${bc.code} ${bc.short_name || bc.name}`" :value="bc.branch_code" />
                  </el-select>
                  <span v-else class="cell-text">{{ getBranchLabel(item[col.key]) }}</span>
                </template>
                <template v-else-if="isEditing(idx) && !readonly">
                  <input
                    v-if="col.type === 'number'"
                    type="number"
                    class="extra-input"
                    :data-seq="inputSeq(idx, maxSizeCount + extraColumns.indexOf(col))"
                    :value="item[col.key] || 0"
                    @input="(e) => onExtraChange(idx, col.key, parseFloat(e.target.value) || 0)"
                    @keyup.enter.stop.prevent="focusNext($event)"
                    @keydown="(e) => onExtraKeydown(e, idx, col.key)"
                  />
                  <el-select
                    v-else-if="col.type === 'select'"
                    :model-value="item[col.key] || 0"
                    size="small"
                    style="width: 100%"
                    @change="(val) => onExtraChange(idx, col.key, val)"
                  >
                    <el-option v-for="opt in col.options" :key="opt.value" :label="opt.label" :value="opt.value" />
                  </el-select>
                  <input
                    v-else
                    type="text"
                    class="extra-input"
                    :data-seq="inputSeq(idx, maxSizeCount + extraColumns.indexOf(col))"
                    :value="item[col.key] || ''"
                    @input="(e) => onExtraChange(idx, col.key, e.target.value)"
                    @keyup.enter.stop.prevent="focusNext($event)"
                  />
                </template>
                <span v-else class="cell-text">
                  <template v-if="col.type === 'select'">{{ col.options?.find((o) => o.value === item[col.key])?.label || '' }}</template>
                  <template v-else-if="col.key === 'ship_price' && type === 'shipment' && taxRate > 0">
                    <template v-if="taxMode === 1">{{ item.ship_price || 0 }}({{ item.ship_price || 0 }})</template>
                    <template v-else>{{ item.ship_price || 0 }}({{ Math.round((item.ship_price || 0) * (1 + taxRate / 100)) }})</template>
                  </template>
                  <template v-else-if="col.key === 'order_price' && type === 'order' && taxRate > 0">
                    <template v-if="taxMode === 1">{{ item.order_price || 0 }}({{ item.order_price || 0 }})</template>
                    <template v-else>{{ item.order_price || 0 }}({{ Math.round((item.order_price || 0) * (1 + taxRate / 100)) }})</template>
                  </template>
                  <template v-else>{{ item[col.key] || (col.type === 'number' ? 0 : '') }}</template>
                </span>
              </td>

              <!-- 合計(金額) -->
              <td v-if="showAmountCol" class="col-amount">
                <template v-if="type === 'shipment' && taxRate > 0">{{ getRowAmount(item) }}({{ getRowAmountTaxInc(item) }})</template>
                <template v-else>{{ getRowAmount(item) }}</template>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <div class="table-actions" v-if="!readonly">
      <el-button :disabled="!hasFilter" @click="addRow">
        <el-icon><Plus /></el-icon> 新增商品列
      </el-button>
    </div>

    <CostFormulaDialog v-model="showCostFormula" :price="costFormulaPrice" :currency="currentCurrency" @confirm="onCostFormulaConfirm" />
  </div>
</template>

<style scoped>
.size-qty-table {
  margin: 8px 0;
}
.table-wrapper {
  overflow-x: clip;
}
table {
  border-collapse: collapse;
  width: 100%;
  font-size: 16px;
}
th,
td {
  border: 1px solid #dcdfe6;
  padding: 4px 4px;
  text-align: center;
  white-space: nowrap;
}
td.col-size {
  padding: 2px 1px;
}
thead {
  position: sticky;
  top: 0;
  z-index: 2;
}
th {
  background: #f5f7fa;
  font-weight: 600;
  font-size: 15px;
  /* 用 outline 取代 collapse 邊框，不會被其他 cell 蓋過 */
  border: none;
  outline: 1px solid #dcdfe6;
  outline-offset: -1px;
}
.col-action {
  width: 64px;
}
.col-model {
  min-width: 200px;
  width: 200px;
}
.col-size-group {
  width: 36px;
}
.col-size {
  width: 40px;
}
.col-total {
  width: 46px;
  font-weight: 600;
  background: #fafafa;
}
.col-amount {
  width: 120px;
  font-weight: 600;
  background: #fafafa;
  white-space: nowrap;
}
.col-extra {
  /* 自動分配剩餘寬度 */
}
.th-with-tip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  cursor: help;
}

/* 操作按鈕 */
.action-btns {
  display: flex;
  gap: 2px;
  justify-content: center;
}

/* 整列可點擊 */
.row-clickable {
  cursor: pointer;
}
.row-clickable:hover td {
  background: #f8f8f8;
}

/* 型號文字 */
.cell-model-text {
  display: block;
  min-height: 20px;
  line-height: 20px;
}
/* active 整列底色 */
.row-active td {
  background: #f0f0f0;
}

/* 一般文字儲存格 */
.cell-text {
  display: block;
  min-height: 20px;
  line-height: 20px;
}

/* 編輯中的列底色 */
.row-editing {
  background: #fafcff;
}

/* 輸入框 */
.size-input,
.extra-input {
  width: 100%;
  border: 1px solid #dcdfe6;
  border-radius: 2px;
  padding: 2px 4px;
  text-align: center;
  font-size: 16px;
  outline: none;
  box-sizing: border-box;
}
.size-input {
  width: 36px;
}
.extra-input {
  width: 100%;
}
.size-input:focus,
.extra-input:focus {
  border-color: #409eff;
}
.size-input::-webkit-inner-spin-button,
.size-input::-webkit-outer-spin-button,
.extra-input::-webkit-inner-spin-button,
.extra-input::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.row-info-header th,
.row-info-header td {
  background: #f0f7ff;
  font-size: 14px;
  padding: 2px 4px;
  color: #606266;
  border: none;
  outline: 1px solid #dcdfe6;
  outline-offset: -1px;
}
.row-info-header .col-model {
  font-weight: 600;
  text-align: left;
  padding-left: 8px;
}
.info-cell {
  font-weight: 600;
  color: #303133;
}
.deal-flag-full {
  color: #67c23a;
  font-weight: 700;
}
.deal-flag-partial {
  color: #e6a23c;
  font-weight: 700;
}
.table-actions {
  margin-top: 8px;
}
</style>
