// 遠端搜尋避免 race condition:慢的舊請求回來會覆蓋掉快的新請求結果。
// 用法:
//   const guard = createRaceGuard()
//   async function search(q) {
//     const token = guard.next()
//     try {
//       const res = await api(q)
//       if (!guard.isLatest(token)) return  // 已有更新的查詢,丟棄這次結果
//       options.value = res
//     } catch {
//       if (guard.isLatest(token)) options.value = []
//     } finally {
//       if (guard.isLatest(token)) loading.value = false
//     }
//   }
export function createRaceGuard() {
  let seq = 0
  return {
    next: () => ++seq,
    isLatest: (token) => token === seq,
  }
}
