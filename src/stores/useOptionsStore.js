import axios from 'axios'
import { getCustomerOptions } from '@/api/customer'
import { getVendorOptions } from '@/api/vendor'
import { getAccounts } from '@/api/admin'
import { getCurrencies } from '@/api/masterData'

// status: 'idle' | 'loading' | 'success' | 'error'
// idle  → 還沒抓過,或上次被 cancel
// loading → 正在抓
// success → 抓成功
// error   → 抓失敗(非 cancel),保留舊資料,等下次 ensure 重抓
export const useOptionsStore = defineStore('options', () => {
  const customers = ref([])
  const customersStatus = ref('idle')
  const customersError = ref(null)
  let _customersPromise = null

  const vendors = ref([])
  const vendorsStatus = ref('idle')
  const vendorsError = ref(null)
  let _vendorsPromise = null

  const admins = ref([])
  const adminsStatus = ref('idle')
  const adminsError = ref(null)
  let _adminsPromise = null

  const currencies = ref([])
  const currenciesStatus = ref('idle')
  const currenciesError = ref(null)
  let _currenciesPromise = null

  // 向後相容:全部 4 支都 success 才算 loaded
  const loaded = computed(
    () =>
      customersStatus.value === 'success' &&
      vendorsStatus.value === 'success' &&
      adminsStatus.value === 'success' &&
      currenciesStatus.value === 'success',
  )

  function _shouldFetch(status, value) {
    // loading 中:由現有 promise 接手
    if (status === 'loading') return false
    // success 且有資料:不重抓
    if (status === 'success' && value.length > 0) return false
    // 其他(idle / error / success-but-empty)都該抓
    return true
  }

  function ensureCustomers() {
    if (_customersPromise) return _customersPromise
    if (!_shouldFetch(customersStatus.value, customers.value)) return Promise.resolve()
    customersStatus.value = 'loading'
    _customersPromise = getCustomerOptions()
      .then((res) => {
        customers.value = res.Data || []
        customersStatus.value = 'success'
        customersError.value = null
      })
      .catch((err) => {
        if (axios.isCancel(err)) {
          // 切頁 abort:回到 idle 讓下次 ensure 還能抓
          customersStatus.value = 'idle'
          return
        }
        customersStatus.value = 'error'
        customersError.value = err
        // 不清空 customers.value:保留舊資料 (stale-while-revalidate)
      })
      .finally(() => {
        _customersPromise = null
      })
    return _customersPromise
  }

  function ensureVendors() {
    if (_vendorsPromise) return _vendorsPromise
    if (!_shouldFetch(vendorsStatus.value, vendors.value)) return Promise.resolve()
    vendorsStatus.value = 'loading'
    _vendorsPromise = getVendorOptions()
      .then((res) => {
        vendors.value = res.Data || []
        vendorsStatus.value = 'success'
        vendorsError.value = null
      })
      .catch((err) => {
        if (axios.isCancel(err)) {
          vendorsStatus.value = 'idle'
          return
        }
        vendorsStatus.value = 'error'
        vendorsError.value = err
      })
      .finally(() => {
        _vendorsPromise = null
      })
    return _vendorsPromise
  }

  function ensureAdmins() {
    if (_adminsPromise) return _adminsPromise
    if (!_shouldFetch(adminsStatus.value, admins.value)) return Promise.resolve()
    adminsStatus.value = 'loading'
    _adminsPromise = getAccounts()
      .then((res) => {
        admins.value = res.Data || []
        adminsStatus.value = 'success'
        adminsError.value = null
      })
      .catch((err) => {
        if (axios.isCancel(err)) {
          adminsStatus.value = 'idle'
          return
        }
        adminsStatus.value = 'error'
        adminsError.value = err
      })
      .finally(() => {
        _adminsPromise = null
      })
    return _adminsPromise
  }

  function ensureCurrencies() {
    if (_currenciesPromise) return _currenciesPromise
    if (!_shouldFetch(currenciesStatus.value, currencies.value)) return Promise.resolve()
    currenciesStatus.value = 'loading'
    _currenciesPromise = getCurrencies({ page_size: 9999 })
      .then((res) => {
        currencies.value = res.Data || []
        currenciesStatus.value = 'success'
        currenciesError.value = null
      })
      .catch((err) => {
        if (axios.isCancel(err)) {
          currenciesStatus.value = 'idle'
          return
        }
        currenciesStatus.value = 'error'
        currenciesError.value = err
      })
      .finally(() => {
        _currenciesPromise = null
      })
    return _currenciesPromise
  }

  // 向後相容 API:同時 fire 4 支
  async function load() {
    await Promise.allSettled([ensureCustomers(), ensureVendors(), ensureAdmins(), ensureCurrencies()])
  }

  // 把所有 resource 標為 idle,但**不清空** array (避免 dropdown 立刻變空畫面)
  // 下次 ensure 時會重抓並覆蓋
  function invalidate() {
    customersStatus.value = 'idle'
    vendorsStatus.value = 'idle'
    adminsStatus.value = 'idle'
    currenciesStatus.value = 'idle'
  }

  // logout 時呼叫:不只標 idle,還清空陣列,避免帳號之間殘留
  function clearAll() {
    customers.value = []
    customersStatus.value = 'idle'
    customersError.value = null
    vendors.value = []
    vendorsStatus.value = 'idle'
    vendorsError.value = null
    admins.value = []
    adminsStatus.value = 'idle'
    adminsError.value = null
    currencies.value = []
    currenciesStatus.value = 'idle'
    currenciesError.value = null
  }

  return {
    customers,
    customersStatus,
    customersError,
    vendors,
    vendorsStatus,
    vendorsError,
    admins,
    adminsStatus,
    adminsError,
    currencies,
    currenciesStatus,
    currenciesError,
    loaded,
    load,
    ensureCustomers,
    ensureVendors,
    ensureAdmins,
    ensureCurrencies,
    invalidate,
    clearAll,
  }
})
