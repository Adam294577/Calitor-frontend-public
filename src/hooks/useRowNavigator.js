/**
 * 列表筆數切換（上筆 / 下筆）
 *
 * 用於有「列表查詢 + 編輯彈窗」的單據頁，讓使用者在彈窗內直接切換到
 * 列表的前/後一筆，免關閉重開。
 *
 * @param {Object} options
 * @param {import('vue').Ref<Array>} options.items - 列表資料
 * @param {import('vue').Ref<any>} options.editingId - 目前編輯中的識別值
 * @param {string} [options.idKey] - items 內每筆資料對應 editingId 的欄位，預設 'id'
 * @param {(row: any) => any} options.openEdit - 切換到指定 row 時呼叫，通常重用頁面既有的 openEdit
 */
export function useRowNavigator({ items, editingId, idKey = 'id', openEdit }) {
  const currentIndex = computed(() => {
    if (editingId.value == null) return -1
    return items.value.findIndex((r) => r?.[idKey] === editingId.value)
  })

  const hasPrev = computed(() => currentIndex.value > 0)
  const hasNext = computed(() => currentIndex.value >= 0 && currentIndex.value < items.value.length - 1)

  function goPrev() {
    if (!hasPrev.value) return
    openEdit(items.value[currentIndex.value - 1])
  }

  function goNext() {
    if (!hasNext.value) return
    openEdit(items.value[currentIndex.value + 1])
  }

  return { currentIndex, hasPrev, hasNext, goPrev, goNext }
}
