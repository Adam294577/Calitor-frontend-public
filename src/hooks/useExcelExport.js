import { exportAoaToExcel } from '@/utils/exportExcel'

/**
 * 包裝 exportAoaToExcel,自動處理錯誤並以 ElMessage 提示。
 * 用法:`const exportExcel = useExcelExport(); await exportExcel(aoa, fileName, options)`
 */
export function useExcelExport() {
  return async function exportExcel(aoa, fileName, options = {}) {
    try {
      await exportAoaToExcel(aoa, fileName, options)
    } catch (err) {
      ElMessage.error(err?.message || 'Excel 匯出失敗')
    }
  }
}
