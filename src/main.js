import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { ElMessage } from 'element-plus'
import {
  Odometer,
  User,
  UserFilled,
  Lock,
  ArrowRight,
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  DArrowLeft,
  DArrowRight,
  SwitchButton,
  Plus,
  Check,
  Folder,
  OfficeBuilding,
  Van,
  Stamp,
  ShoppingBag,
  Setting,
  Tools,
  PriceTag,
  Location,
  Postcard,
  Medal,
  Search,
  Tickets,
  Document,
  Close,
  EditPen,
  Box,
  DataAnalysis,
  Camera,
  Upload,
  UploadFilled,
  Printer,
  Delete,
  Wallet,
  InfoFilled,
} from '@element-plus/icons-vue'

import DragHandle from '@/components/icons/DragHandle.vue'

import App from './App.vue'

import { setupRouter } from './router'
import { vEnterNext } from '@/utils/enterNext'
import { installSelectTypeAheadEnter } from '@/utils/selectTypeAheadEnter'

import './assets/main.scss'
import 'virtual:uno.css'
// import '@unocss/reset/normalize.css';

// import '@unocss/reset/eric-meyer.css';
import '@unocss/reset/tailwind.css'

// 警告/錯誤訊息停留時間延長到 5 秒(success 維持 Element Plus 預設 3 秒)
// 呼叫端若有自帶 duration,以呼叫端為準
const wrapMessage = (originalFn, duration) => (options) => {
  if (typeof options === 'string') {
    return originalFn({ message: options, duration })
  }
  return originalFn({ duration, ...options })
}
ElMessage.error = wrapMessage(ElMessage.error, 5000)
ElMessage.warning = wrapMessage(ElMessage.warning, 5000)

const app = createApp(App)

const icons = {
  Odometer,
  User,
  UserFilled,
  Lock,
  ArrowRight,
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  DArrowLeft,
  DArrowRight,
  SwitchButton,
  Plus,
  Check,
  Folder,
  OfficeBuilding,
  Van,
  Stamp,
  ShoppingBag,
  Setting,
  Tools,
  PriceTag,
  Location,
  Postcard,
  Medal,
  Search,
  Tickets,
  Document,
  Close,
  EditPen,
  Box,
  DataAnalysis,
  Camera,
  Upload,
  UploadFilled,
  Printer,
  Delete,
  Wallet,
  InfoFilled,
  DragHandle,
}
for (const [key, component] of Object.entries(icons)) {
  app.component(key, component)
}

app.directive('enter-next', vEnterNext)

installSelectTypeAheadEnter()

const pinia = createPinia()
app.use(pinia)

const router = setupRouter()
app.use(router)
app.mount('#app')
