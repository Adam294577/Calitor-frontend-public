/**
 * 監聽 dialog 的開關狀態，開啟時鎖定 body scroll
 * @param {import('vue').Ref<boolean>} dialogRef - dialog 的 v-model ref
 * @param {string} className - 要加到 html 上的 class，預設 'crud-dialog-open'
 */
export function useDialogBodyLock(dialogRef, className = 'crud-dialog-open') {
  watch(dialogRef, (val) => {
    document.documentElement.classList.toggle(className, val)
  })
}
