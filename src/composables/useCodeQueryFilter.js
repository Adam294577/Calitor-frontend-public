import { useDebouncedFn } from '@/utils/debounce'
import { filterByCodeQuery } from '@/utils/vendorSearch'

// Master data 下拉(廠商/客戶/庫點)搜尋邏輯一站式打包。
//
// 解決一個踩過的雷:當多個 el-select 共用同一個 displayed 陣列時,
// 任一下拉搜尋後不清空就關閉,殘留的 query 讓 displayed 變成子集,
// 造成 v-model 已綁的 id 在 options 中被 filter 掉、label 顯示空白(看不到中文)。
// 本 composable 在 dropdown close 時自動清空 query,page 不會再漏寫 reset。
//
// 用法(維持業界既有命名,template 不用改):
//   const {
//     displayed: displayedVendors,
//     filterMethod: vendorFilterMethod,
//     onVisibleChange: onVendorVisibleChange,
//   } = useCodeQueryFilter(() => optionsStore.vendors)
//
// Template:
//   <el-select
//     v-bind="vendorsBind"
//     :filter-method="vendorFilterMethod"
//     @visible-change="onVendorVisibleChange"
//     v-model="row.vendor_id"
//   >
//     <el-option v-for="v in displayedVendors" :key="v.id" :label="..." :value="v.id" />
//   </el-select>
//
// source 可傳 Ref / ComputedRef / function (toValue 解析)。
// 與 useOptionsBindings 的 vendorsBind 同用時,兩個 onVisibleChange 在 Vue 3
// mergeProps 對 onXxx 會合併成陣列觸發 — ensure 載入跟 reset query 都會跑,
// 不會互蓋(條件是用 v-bind + @event 的 template 寫法,不是手動 { ...a, ...b })。
export function useCodeQueryFilter(source, { debounce = 150, emptyLimit = 0 } = {}) {
  const query = ref('')
  const filterMethod = useDebouncedFn((q) => {
    query.value = q || ''
  }, debounce)
  // 主動清 query + 取消 pending debounce timer。
  // 用於「dropdown 在 open 狀態被外層 :key remount 強制 unmount」這類跳過
  // Element Plus close lifecycle 的場景 — page 需自行在 form 替換前呼叫,
  // 避免上一筆殘留的 query 把新一筆已選的 id 從 displayed filter 掉。
  function reset() {
    filterMethod.cancel()
    query.value = ''
  }
  function onVisibleChange(visible) {
    if (!visible) reset()
  }
  const displayed = computed(() => filterByCodeQuery(toValue(source) ?? [], query.value, emptyLimit))
  return { query, displayed, filterMethod, onVisibleChange, reset }
}
