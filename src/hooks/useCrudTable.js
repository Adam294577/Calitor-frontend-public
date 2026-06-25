import axios from 'axios'
import { useDebouncedFn } from '@/utils/debounce'

/**
 * @param {Object} options
 * @param {Object} options.api - { list, create, update, delete }
 * @param {string} options.label - 資源名稱，如 '品牌'
 * @param {Function} options.emptyForm - 回傳空表單的工廠函式
 * @param {Function} [options.mapEditRow] - (row) => form，編輯時從 row 映射 form 值
 * @param {Function} [options.deleteLabel] - (row) => string，刪除確認訊息中的名稱
 * @param {Function} [options.buildParams] - () => extra params，額外的查詢參數
 * @param {boolean} [options.manualSearch] - true 時關閉 search 自動觸發，改由 doSearch 按鈕觸發
 * @param {Function} [options.onReset] - 重置按鈕呼叫，用於清空此頁面自定的 filter 變數
 * @param {Function} [options.afterSubmit] - 新增/更新成功後呼叫（例如使共享的 optionsStore 快取失效）
 * @param {Function} [options.afterDelete] - 刪除成功後呼叫（同 afterSubmit 用途）
 * @param {Function} [options.keepOpenAfterSubmit] - () => boolean，回傳 true 時儲存成功後不關閉 dialog（讓使用者繼續用上/下筆切換）
 */
export function useCrudTable({
  api,
  label,
  emptyForm,
  mapEditRow,
  deleteLabel,
  buildParams,
  manualSearch = false,
  onReset,
  afterSubmit,
  afterDelete,
  keepOpenAfterSubmit,
}) {
  const items = ref([])
  const total = ref(0)
  const currentPage = ref(1)
  const pageSize = ref(50)
  const loading = ref(false)
  const showDialog = ref(false)
  const dialogTitle = ref('')
  const editingId = ref(null)
  const formRef = ref(null)
  const search = ref('')
  const form = ref(emptyForm())

  async function fetchData() {
    if (loading.value) return
    loading.value = true
    try {
      const params = { page: currentPage.value, page_size: pageSize.value }
      if (search.value) params.search = search.value
      if (buildParams) Object.assign(params, buildParams())
      const res = await api.list(params)
      items.value = res.Data
      total.value = res.Total || 0
    } catch (err) {
      if (axios.isCancel(err)) return
      items.value = []
      ElMessage.error(err.response?.data?.Message || `載入${label}失敗`)
    } finally {
      loading.value = false
    }
  }

  const debouncedFetch = useDebouncedFn(() => {
    currentPage.value = 1
    fetchData()
  }, 300)

  if (!manualSearch) {
    watch(search, debouncedFetch)
  }

  function doSearch() {
    currentPage.value = 1
    fetchData()
  }

  function resetSearch() {
    search.value = ''
    if (onReset) onReset()
    currentPage.value = 1
    fetchData()
  }

  function handlePageChange(page) {
    currentPage.value = page
    fetchData()
  }

  function handleSizeChange(size) {
    pageSize.value = size
    currentPage.value = 1
    fetchData()
  }

  function scrollDialogTop() {
    nextTick(() => {
      const dlg = document.querySelector('.el-dialog__body')
      if (dlg) dlg.scrollTop = 0
    })
  }

  function openCreate() {
    dialogTitle.value = `新增${label}`
    editingId.value = null
    form.value = emptyForm()
    showDialog.value = true
    scrollDialogTop()
    nextTick(() => formRef.value?.clearValidate())
  }

  function openEdit(row) {
    dialogTitle.value = `修改${label}`
    editingId.value = row.id
    form.value = mapEditRow ? mapEditRow(row) : { ...row }
    showDialog.value = true
    scrollDialogTop()
    nextTick(() => formRef.value?.clearValidate())
  }

  async function submitForm() {
    try {
      await formRef.value.validate()
    } catch {
      return
    }
    try {
      if (editingId.value) {
        await api.update(editingId.value, form.value)
        ElMessage.success('更新成功')
      } else {
        await api.create(form.value)
        ElMessage.success('新增成功')
      }
      if (!keepOpenAfterSubmit || !keepOpenAfterSubmit()) {
        showDialog.value = false
      }
      fetchData()
      if (afterSubmit) afterSubmit()
    } catch (err) {
      ElMessage.error(err.response?.data?.Message || '操作失敗')
    }
  }

  async function handleDelete(row) {
    const name = deleteLabel ? deleteLabel(row) : row.name
    await ElMessageBox.confirm(`確定要刪除${label}「${name}」嗎？`, '確認', { type: 'warning' })
    try {
      await api.delete(row.id)
      ElMessage.success('刪除成功')
      fetchData()
      if (afterDelete) afterDelete()
    } catch (err) {
      ElMessage.error(err.response?.data?.Message || '操作失敗')
    }
  }

  return {
    items,
    total,
    currentPage,
    pageSize,
    loading,
    showDialog,
    dialogTitle,
    editingId,
    formRef,
    search,
    form,
    fetchData,
    doSearch,
    resetSearch,
    handlePageChange,
    handleSizeChange,
    openCreate,
    openEdit,
    submitForm,
    handleDelete,
  }
}
