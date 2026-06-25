/**
 * v-enter-next: 將容器內的 Enter 行為改為 Tab(跳到下一個輸入框)
 *
 * 用法:
 *   <el-form v-enter-next>...</el-form>
 *
 * 行為:
 *   - 容器內任一 input/el-select/el-input-number 按 Enter,
 *     會聚焦到 DOM 順序的下一個可輸入欄位
 *   - textarea / button / radio / checkbox / file 不參與
 *   - 個別欄位想跳過: 在 input 上加 data-enter-next-skip
 *   - 中文輸入法 composition 中的 Enter 會放行(讓 IME 確認)
 *
 * 為何 keyup 而非 keydown 跳格:
 *   element-plus 的 el-select 在 keydown 階段會
 *   preventDefault + stopPropagation(見 useSelect handleKeydown),form 收不到 keydown,
 *   會導致選完選項後不會跳下一格。改在 keyup 階段觸發,el-select 沒攔 keyup,
 *   而且選擇邏輯已在 keydown 完成、value 已經更新好,跳格時機也對。
 */

const FOCUSABLE_SELECTOR = [
  'input:not([disabled]):not([readonly]):not([type=hidden])',
  ':not([type=checkbox]):not([type=radio]):not([type=file])',
  ':not([type=submit]):not([type=button]):not([aria-hidden=true])',
  ', textarea:not([disabled]):not([readonly])',
].join('')

function shouldSkipSource(target) {
  if (!target) return true
  const tag = target.tagName
  if (tag === 'TEXTAREA') return true
  if (tag === 'BUTTON') return true
  if (tag === 'INPUT') {
    const t = target.type
    if (t === 'submit' || t === 'button' || t === 'checkbox' || t === 'radio' || t === 'file') return true
  }
  if (target.dataset && 'enterNextSkip' in target.dataset) return true
  return false
}

function isVisible(el) {
  if (!el) return false
  if (el.offsetParent !== null) return true
  // fallback: position:fixed 元素 offsetParent 為 null
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

// keydown: 只擋掉 Enter 預設行為(避免外層 form 觸發 submit),不在這裡跳格
function keydownHandler(event) {
  if (event.key !== 'Enter') return
  if (event.isComposing || event.keyCode === 229) return
  const target = event.target
  if (shouldSkipSource(target)) return
  event.preventDefault()
}

// keyup: 真正執行跳格邏輯
//   一般 input: el-select 沒攔 keyup,直接跳下一格
//   el-select filterable: keydown 時 element-plus 已選好 option / 關掉 dropdown,
//     focus 仍在 select 的 input 上,keyup 在這裡觸發跳下一格
function keyupHandler(event) {
  if (event.key !== 'Enter') return
  if (event.isComposing || event.keyCode === 229) return
  const target = event.target
  if (shouldSkipSource(target)) return

  event.preventDefault()
  event.stopPropagation()

  const root = event.currentTarget
  const all = Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR))
  const focusables = all.filter(isVisible)
  const idx = focusables.indexOf(target)
  if (idx === -1 || idx === focusables.length - 1) return

  const next = focusables[idx + 1]
  next.focus()
  // text 類欄位 focus 後選取既有內容,方便覆寫
  if (next.tagName === 'INPUT' && next.value && (next.type === 'text' || next.type === 'number' || !next.type)) {
    try {
      next.select()
    } catch {
      /* ignore */
    }
  }
}

export const vEnterNext = {
  mounted(el) {
    el.__enterNextKeydown__ = keydownHandler
    el.__enterNextKeyup__ = keyupHandler
    el.addEventListener('keydown', keydownHandler)
    el.addEventListener('keyup', keyupHandler)
  },
  unmounted(el) {
    if (el.__enterNextKeydown__) {
      el.removeEventListener('keydown', el.__enterNextKeydown__)
      el.removeEventListener('keyup', el.__enterNextKeyup__)
      delete el.__enterNextKeydown__
      delete el.__enterNextKeyup__
    }
  },
}
