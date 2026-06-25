import dayjs from 'dayjs'

/**
 * 取得今天日期字串
 * @param {string} format - 日期格式，預設 'YYYYMMDD'
 * @returns {string}
 */
export function today(format = 'YYYYMMDD') {
  return dayjs().format(format)
}

/**
 * 格式化日期
 * @param {string|Date|dayjs.Dayjs} date
 * @param {string} format - 日期格式，預設 'YYYYMMDD'
 * @returns {string}
 */
export function formatDate(date, format = 'YYYYMMDD') {
  return dayjs(date).format(format)
}
