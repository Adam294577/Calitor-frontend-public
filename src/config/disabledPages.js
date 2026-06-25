import { menuMeta } from '@/router/menu'

// 暫時停用的頁面 key（對應 permission tree node.key）
export const DISABLED_PAGE_KEYS = new Set(['dashboard', 'vendor-categories'])

// 從 menuMeta 自動推算被封鎖的路徑（排除 null 和 '/'）
export const DISABLED_PATHS = new Set([...DISABLED_PAGE_KEYS].map((key) => menuMeta[key]?.path).filter((path) => path && path !== '/'))
