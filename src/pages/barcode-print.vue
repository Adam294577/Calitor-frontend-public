<script setup>
import SizeQtyTable from '@/components/SizeQtyTable.vue'

const items = ref([])

// 明碼（人類可讀、印在標籤上的文字）：{model_code}-{size}{advice_price}08
function buildBarcodeText(modelCode, sizeValue, advicePrice) {
  return `${modelCode}-${sizeValue}${advicePrice || 0}08`
}

// barcode 掃描值（短格式，同 SYY*.TXT）：{model_code} {size_group_code}{sort_order_2位}
// model 與 group 中間有一個空格
function buildBarcodeValue(modelCode, groupCode, sortOrder) {
  return `${modelCode} ${groupCode}${String(sortOrder).padStart(2, '0')}`
}

const previewLabels = computed(() => {
  const labels = []
  for (const item of items.value) {
    if (!item.product_id || !item._sizeOptions) continue
    const modelCode = item._product?.model_code || ''
    if (!modelCode) continue
    const advicePrice = item.advice_price || 0
    const group = (item._sizeGroups || []).find((g) => g.id === item.size_group_id)
    const groupCode = group?.code || ''
    item._sizeOptions.forEach((opt, idx) => {
      const qty = item._sizeQty?.[opt.id] || 0
      if (qty <= 0) return
      const sizeValue = opt.code || opt.label || ''
      const sortOrder = opt.sort_order || idx + 1
      const text = buildBarcodeText(modelCode, sizeValue, advicePrice)
      const code = buildBarcodeValue(modelCode, groupCode, sortOrder)
      for (let n = 0; n < qty; n++) {
        labels.push({ text, code, size: sizeValue })
      }
    })
  }
  return labels
})

// 橫式 100mm x 20mm @ 203dpi = 800 x 160 dots（1mm ≈ 8 dots）
// 各元素位置依使用者實測 mm + 字高再 +1mm（09-3 回饋）
// CODE128 加 mode A（auto）讓純數字段用 subset C 壓縮、避免覆蓋 size
// 大區 0~65mm：大明碼字 (x=2,y=4,h=6) / barcode (x=2,y=11,45x6.5) / size (x=50,y=11,h=6)
// 小區 65~100mm：小明碼字 (x=71,y=6,h=4) / barcode (x=71,y=12,22x6) / size (x=93,y=12,h=4.5)
function generateZPL(label) {
  const lines = [
    '^XA',
    '^PW800',
    '^LL160',
    '^CI28',
    // === 大區 ===
    // 大明碼字（顯示用長字串）h=48(6mm) w=40（barcode 變短後字寬不需 44）
    `^FO16,32^A0N,48,40^FD${label.text}^FS`,
    // 大 barcode（編碼短字串）y=10 + mode A
    `^FO16,80^BY2^BCN,52,N,N,N,A^FD${label.code}^FS`,
    // 大 size x=50 y=10 h=48 w=40（barcode 右邊界名義 47mm，給 3mm buffer 避免 mode A stop pattern 蓋到）
    label.size ? `^FO400,80^A0N,48,40^FD${label.size}^FS` : '',
    // === 小區 ===
    // 小明碼字（顯示用長字串）目標 x=69（ZPL 送 67）y=6 h=4mm
    `^FO536,48^A0N,32,22^FD${label.text}^FS`,
    // 小 barcode（編碼短字串）目標 x=69 y=10 + mode A
    `^FO536,80^BY1^BCN,48,N,N,N,A^FD${label.code}^FS`,
    // 小 size 目標 x=93 y=10，ZPL x 送 91 補償印表機偏移（與大區一致給 2mm buffer）
    label.size ? `^FO728,80^A0N,36,22^FD${label.size}^FS` : '',
    '^XZ',
  ]
  return lines.filter(Boolean).join('\n')
}

const ZBP_BASE = location.protocol === 'https:' ? 'https://localhost:9101' : 'http://localhost:9100'

async function handleClear() {
  if (!items.value.length) return
  try {
    await ElMessageBox.confirm('確定要清除所有商品列嗎？', '確認清除', { type: 'warning' })
  } catch {
    return
  }
  items.value = []
}

async function handlePrint() {
  if (!previewLabels.value.length) {
    ElMessage.warning('請至少選一個型號並輸入尺寸數量')
    return
  }

  try {
    const res = await fetch(`${ZBP_BASE}/available`, { signal: AbortSignal.timeout(3000) })
    if (!res.ok) throw new Error('service error')
    const data = await res.json()
    const device = data?.printer?.[0]
    if (!device) throw new Error('no printer')

    for (const label of previewLabels.value) {
      await fetch(`${ZBP_BASE}/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device, data: generateZPL(label) }),
      })
    }
    ElMessage.success(`已送出 ${previewLabels.value.length} 張`)
  } catch (e) {
    if (e.message === 'no printer') {
      ElMessage.error('找不到印表機，請確認 GT800 已連接')
    } else {
      ElMessage.error('找不到 Zebra Browser Print，請安裝並確認服務已啟動（或 CORS 未設定）')
    }
  }
}
</script>

<template>
  <div class="barcode-page">
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">條碼列印</h2>
      <div class="flex items-center gap-2">
        <span v-if="previewLabels.length" class="color-gray-500 text-sm">將列印 {{ previewLabels.length }} 張</span>
        <el-button @click="handleClear">清除</el-button>
        <el-button type="warning" @click="handlePrint">列印</el-button>
      </div>
    </div>

    <el-card>
      <SizeQtyTable v-model="items" type="barcode-print" />
    </el-card>
  </div>
</template>
