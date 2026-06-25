/**
 * 補救「移除 default-first-option」後遺留的副作用:
 *
 *   使用者打字過濾 + 直接 Enter:
 *     element-plus 的 selectOption() 取 optionsArray[states.hoveringIndex]。
 *     當前綁定值被過濾掉時 hoveringIndex 為 -1,Enter 等於 no-op,
 *     使用者看到的是「選不到第一個 match」。
 *
 * 此 handler 在 document keydown capture 階段先處理:
 *   - target 在 .el-select 內、dropdown 開啟、states.inputValue 非空
 *   - 取 optionsArray 第一個 visible 且非 disabled 的 option
 *   - 呼叫 handleOptionSelect 完成選取
 *   - preventDefault + stopPropagation 阻止 element-plus 自身的 keydown
 *
 * 若 states.inputValue 為空(沒過濾) → 不介入,維持原本「保留當前綁定值」。
 *
 * 與 v-enter-next 不衝突: 本 handler 只攔 keydown.Enter,enterNext 的跳格在 keyup 階段。
 *
 * 為何用全域 document 監聽而非 directive: 全專案 70+ el-select,
 *   一個監聽 + closest('.el-select') 比每個 select 各別掛 ref/handler 簡潔得多。
 */

function handler(event) {
  if (event.key !== 'Enter') return
  if (event.isComposing || event.keyCode === 229) return
  const target = event.target
  if (!target || typeof target.closest !== 'function') return
  const selectRoot = target.closest('.el-select')
  if (!selectRoot) return
  const proxy = selectRoot.__vueParentComponent?.proxy
  if (!proxy || !proxy.expanded) return
  const query = (proxy.states?.inputValue || '').trim()
  if (!query) return
  const first = proxy.optionsArray?.find((o) => o && o.visible && !o.isDisabled)
  if (!first) return
  proxy.handleOptionSelect(first)
  event.preventDefault()
  event.stopPropagation()
}

let installed = false
export function installSelectTypeAheadEnter() {
  if (installed) return
  document.addEventListener('keydown', handler, true)
  installed = true
}
