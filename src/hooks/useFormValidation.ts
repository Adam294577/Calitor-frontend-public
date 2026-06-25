import { ref, type Ref } from 'vue'

/**
 * 驗證規則類型
 */
export interface ValidationRule {
  required?: boolean
  message?: string
  validator?: (value: any) => string | null
  min?: number
  max?: number
  pattern?: RegExp
}

/**
 * 驗證規則集合
 */
export type ValidationRules<T extends Record<string, any>> = {
  [K in keyof T]?: ValidationRule[]
}

/**
 * 錯誤訊息集合
 */
export type ValidationErrors<T extends Record<string, any>> = {
  [K in keyof T]?: string
}

/**
 * 表單驗證 Hook
 * @param rules 驗證規則
 * @returns 驗證相關的方法和狀態
 */
export function useFormValidation<T extends Record<string, any>>(rules: ValidationRules<T>) {
  const errors = ref<ValidationErrors<T>>({}) as Ref<ValidationErrors<T>>

  /**
   * 驗證單個欄位
   * @param field 欄位名稱
   * @param value 欄位值
   * @returns 錯誤訊息，無錯誤返回 null
   */
  const validateField = (field: keyof T, value: any): string | null => {
    const fieldRules = rules[field]
    if (!fieldRules || fieldRules.length === 0) {
      return null
    }

    for (const rule of fieldRules) {
      // 必填驗證
      if (rule.required) {
        // 檢查 null、undefined
        if (value === null || value === undefined) {
          return rule.message || `${String(field)} 為必填欄位`
        }
        // 如果是字串，檢查是否為空字串或只有空白
        if (typeof value === 'string') {
          if (value === '' || !value.trim()) {
            return rule.message || `${String(field)} 為必填欄位`
          }
        }
        // 如果是數字，檢查是否為 0（通常 0 是有效值，但如果欄位允許 null，則需要檢查）
        // 這裡假設 0 是有效值，如果是必填且不允許 0，可以在 validator 中自定義
      }

      // 自定義驗證器
      if (rule.validator) {
        const error = rule.validator(value)
        if (error) {
          return rule.message || error
        }
      }

      // 最小長度驗證（適用於字串和陣列）
      if (rule.min !== undefined) {
        const length = typeof value === 'string' ? value.length : Array.isArray(value) ? value.length : value
        if (length < rule.min) {
          return rule.message || `${String(field)} 長度不能少於 ${rule.min}`
        }
      }

      // 最大長度驗證（適用於字串和陣列）
      if (rule.max !== undefined) {
        const length = typeof value === 'string' ? value.length : Array.isArray(value) ? value.length : value
        if (length > rule.max) {
          return rule.message || `${String(field)} 長度不能超過 ${rule.max}`
        }
      }

      // 正則表達式驗證
      if (rule.pattern && typeof value === 'string') {
        if (!rule.pattern.test(value)) {
          return rule.message || `${String(field)} 格式不正確`
        }
      }
    }

    return null
  }

  /**
   * 驗證所有欄位
   * @param formData 表單資料
   * @returns 是否通過驗證
   */
  const validate = (formData: T): boolean => {
    const newErrors: ValidationErrors<T> = {}
    let isValid = true

    for (const field in rules) {
      const value = formData[field]
      const error = validateField(field, value)
      if (error) {
        newErrors[field] = error
        isValid = false
      } else {
        delete newErrors[field]
      }
    }

    errors.value = newErrors
    return isValid
  }

  /**
   * 驗證單個欄位並更新錯誤狀態
   * @param field 欄位名稱
   * @param value 欄位值
   */
  const validateSingle = (field: keyof T, value: any): void => {
    const error = validateField(field, value)
    if (error) {
      errors.value[field] = error
    } else {
      delete errors.value[field]
    }
  }

  /**
   * 清除指定欄位的錯誤
   * @param field 欄位名稱，不傳則清除所有錯誤
   */
  const clearError = (field?: keyof T): void => {
    if (field) {
      delete errors.value[field]
    } else {
      errors.value = {} as ValidationErrors<T>
    }
  }

  /**
   * 取得指定欄位的錯誤訊息
   * @param field 欄位名稱
   * @returns 錯誤訊息，無錯誤返回 undefined
   */
  const getError = (field: keyof T): string | undefined => {
    return errors.value[field]
  }

  /**
   * 檢查是否有錯誤
   * @returns 是否有錯誤
   */
  const hasErrors = (): boolean => {
    return Object.keys(errors.value).length > 0
  }

  /**
   * 滾動到第一個錯誤欄位
   * @param fieldSelector 可選的欄位選擇器函數，用於自定義查找元素的方式
   * @param offset 滾動偏移量（像素），預設為 -100（向上偏移 100px）
   */
  const scrollToFirstError = (fieldSelector?: (field: keyof T) => HTMLElement | null, offset: number = -100): void => {
    if (!hasErrors()) {
      return
    }

    // 取得第一個錯誤欄位
    const firstErrorField = Object.keys(errors.value)[0] as keyof T

    let targetElement: HTMLElement | null = null

    if (fieldSelector) {
      // 使用自定義選擇器
      targetElement = fieldSelector(firstErrorField)
    } else {
      // 預設查找方式：嘗試多種常見的選擇器
      const fieldName = String(firstErrorField)
      // 嘗試查找 el-form-item
      targetElement =
        document.querySelector(`[data-field="${fieldName}"]`) ||
        document.querySelector(`[name="${fieldName}"]`) ||
        document.querySelector(`#${fieldName}`) ||
        document.querySelector(`.field-${fieldName}`)
    }

    if (targetElement) {
      const elementPosition = targetElement.getBoundingClientRect().top
      const offsetPosition = elementPosition + window.pageYOffset + offset

      window.scrollTo({
        top: offsetPosition,
        behavior: 'smooth',
      })

      // 嘗試聚焦到輸入元素
      const inputElement = targetElement.querySelector('input') || targetElement.querySelector('select') || targetElement.querySelector('textarea')
      if (inputElement) {
        setTimeout(() => {
          inputElement.focus()
        }, 300)
      }
    }
  }

  return {
    errors,
    validate,
    validateField,
    validateSingle,
    clearError,
    getError,
    hasErrors,
    scrollToFirstError,
  }
}
