/**
 * arrayParamsSerializer
 *
 * 後端走 c.QueryArray("foo") 時要的格式：`foo=1&foo=2&foo=3`
 * axios 預設會序列化成 `foo[]=1&foo[]=2`（多帶 `[]`），Go gin 讀不到。
 * 陣列欄位展開為重複 key；空值（'' / null / undefined）略過不送。
 */
export function arrayParamsSerializer(params) {
  const parts = []
  for (const [key, val] of Object.entries(params)) {
    if (val === '' || val === null || val === undefined) continue
    if (Array.isArray(val)) {
      val.forEach((v) => parts.push(`${key}=${encodeURIComponent(v)}`))
    } else {
      parts.push(`${key}=${encodeURIComponent(val)}`)
    }
  }
  return parts.join('&')
}
