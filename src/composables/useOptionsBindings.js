import { useOptionsStore } from '@/stores/useOptionsStore'

// 給 master data 類 el-select 一站式綁定:
// - 載入中  → 顯示「載入中...」
// - 載入失敗 → 顯示「載入失敗,請重試」(而不是誤導的「無資料」)
// - 真的空 (success 但 array=[]) → 才顯示「無資料」
// - 任何展開 dropdown 動作都會 ensureXxx,自動補抓失敗 / 過期狀態
//
// 用法:
//   const { customersBind } = useOptionsBindings()
//   <el-select v-bind="customersBind" v-model="...">
export function useOptionsBindings() {
  const store = useOptionsStore()

  function makeBind(statusKey, ensureFn) {
    return computed(() => {
      const status = store[statusKey]
      return {
        loading: status === 'loading',
        'loading-text': '載入中...',
        'no-data-text': status === 'error' ? '載入失敗,請重試' : '無資料',
        onVisibleChange: (visible) => {
          if (visible) ensureFn()
        },
      }
    })
  }

  return {
    customersBind: makeBind('customersStatus', store.ensureCustomers),
    vendorsBind: makeBind('vendorsStatus', store.ensureVendors),
    adminsBind: makeBind('adminsStatus', store.ensureAdmins),
    currenciesBind: makeBind('currenciesStatus', store.ensureCurrencies),
  }
}
