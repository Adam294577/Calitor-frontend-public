<script setup>
import { getMembers, createMember, updateMember, deleteMember } from '@/api/member'
import { getMemberTiers, getBrands } from '@/api/masterData'
import { today } from '@/utils/date'
import { useCrudTable } from '@/hooks/useCrudTable'
import { useDialogBodyLock } from '@/hooks/useDialogBodyLock'
import { usePermissionStore } from '@/stores/usePermissionStore'
import MemberTransactionDialog from '@/components/MemberTransactionDialog.vue'

const { hasPermission } = usePermissionStore()

const memberTiers = ref([])
const brands = ref([])
const filterCardType = ref(null)

const emptyForm = () => ({
  code: '',
  vip_card_no: '',
  gender: '男',
  name: '',
  id_number: '',
  birthday: '',
  join_store: '',
  card_type_id: null,
  home_phone: '',
  mobile_phone: '',
  office_phone: '',
  contact_address: '',
  residence_address: '',
  created_date: today(),
  expiry_date: '',
  brand_ids: [],
  total_spending: 0,
  points: 0,
  spending_discount: 100,
  email: '',
  note: '',
  print_flag: 1,
  credit_limit: 0,
  is_visible: true,
})

const {
  items,
  total,
  currentPage,
  pageSize,
  loading,
  showDialog,
  dialogTitle,
  formRef,
  search,
  form,
  fetchData,
  doSearch,
  resetSearch,
  handlePageChange,
  handleSizeChange,
  openCreate,
  openEdit,
  submitForm,
  handleDelete,
  editingId,
} = useCrudTable({
  api: { list: getMembers, create: createMember, update: updateMember, delete: deleteMember },
  label: '會員',
  emptyForm,
  mapEditRow: (row) => {
    const f = emptyForm()
    for (const key of Object.keys(f)) {
      if (key === 'brand_ids') {
        f.brand_ids = row.brands ? row.brands.map((b) => b.id) : []
      } else {
        f[key] = row[key] ?? f[key]
      }
    }
    return f
  },
  buildParams: () => {
    const p = {}
    if (filterCardType.value) p.card_type_id = filterCardType.value
    return p
  },
  manualSearch: true,
  onReset: () => {
    filterCardType.value = null
  },
})

useDialogBodyLock(showDialog)

const rules = {
  code: [{ required: true, message: '請輸入會員代號', trigger: 'blur' }],
  name: [{ required: true, message: '請輸入會員姓名', trigger: 'blur' }],
}

// === 交易紀錄 Dialog ===
const showTxnDialog = ref(false)
const txnMemberId = ref(null)
const txnMemberCode = ref('')
const txnMemberName = ref('')

function openTransactions(row) {
  txnMemberId.value = row.id
  txnMemberCode.value = row.code
  txnMemberName.value = row.name
  showTxnDialog.value = true
}

onMounted(async () => {
  // 個別容錯:任一 endpoint 沒權限不應拖垮另一個下拉
  const [tierRes, brandRes] = await Promise.allSettled([getMemberTiers({ page_size: 9999 }), getBrands({ page_size: 9999 })])
  if (tierRes.status === 'fulfilled') memberTiers.value = tierRes.value.Data
  if (brandRes.status === 'fulfilled') brands.value = brandRes.value.Data
})
</script>

<template>
  <div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="font-600 text-xl">會員管理</h2>
      <el-button type="primary" @click="openCreate">
        <el-icon><Plus /></el-icon>新增會員
      </el-button>
    </div>

    <el-card>
      <div class="mb-4 flex gap-3">
        <el-input
          v-model="search"
          placeholder="搜尋代號、姓名、VIP卡號、手機..."
          clearable
          :disabled="loading"
          style="width: 350px"
          @keydown.enter.prevent="doSearch"
        >
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <el-select v-model="filterCardType" placeholder="卡別" clearable :disabled="loading" style="width: 160px">
          <el-option v-for="t in memberTiers" :key="t.id" :label="t.name" :value="t.id" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="doSearch">搜尋</el-button>
        <el-button :disabled="loading" @click="resetSearch">清除</el-button>
      </div>
      <el-table v-loading="loading" :data="items" stripe>
        <el-table-column prop="code" label="代號" width="120" sortable />
        <el-table-column prop="name" label="姓名" width="120" sortable />
        <el-table-column prop="vip_card_no" label="VIP卡號" width="140" />
        <el-table-column prop="mobile_phone" label="行動電話" width="140" />
        <el-table-column label="卡別" width="100">
          <template #default="{ row }">{{ row.card_type?.name || '-' }}</template>
        </el-table-column>
        <el-table-column label="顯示" width="80">
          <template #default="{ row }">
            <el-tag :type="row.is_visible ? 'success' : 'info'" size="small">{{ row.is_visible ? '顯示' : '隱藏' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="280">
          <template #default="{ row }">
            <el-button class="btn-gray" @click="openTransactions(row)">交易紀錄</el-button>
            <el-button class="btn-gray" @click="openEdit(row)">修改</el-button>
            <el-button class="btn-danger" @click="handleDelete(row)">刪除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="mt-4 flex justify-end">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[50, 100, 200, 500]"
          layout="total, sizes, prev, pager, next"
          @current-change="handlePageChange"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <el-dialog v-model="showDialog" :title="dialogTitle" width="900px" top="5vh" :close-on-click-modal="false" class="crud-dialog">
      <el-form v-enter-next ref="formRef" :model="form" :rules="rules" label-width="125px" size="large">
        <div class="section-title">基本識別</div>
        <div class="form-grid">
          <el-form-item label="會員代號" prop="code"
            ><el-input v-model="form.code" :disabled="!!editingId && !hasPermission('edit-master-code')"
          /></el-form-item>
          <el-form-item label="VIP卡號"><el-input v-model="form.vip_card_no" /></el-form-item>
        </div>
        <div class="form-grid">
          <el-form-item label="會員姓名" prop="name"><el-input v-model="form.name" /></el-form-item>
          <el-form-item label="性別">
            <el-radio-group v-model="form.gender">
              <el-radio value="男">男</el-radio>
              <el-radio value="女">女</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>
        <div class="form-grid">
          <el-form-item label="身份證字號"><el-input v-model="form.id_number" /></el-form-item>
          <el-form-item label="出生日"><el-input v-model="form.birthday" placeholder="YYYYMMDD" /></el-form-item>
        </div>
        <div class="form-grid">
          <el-form-item label="加入店櫃"><el-input v-model="form.join_store" /></el-form-item>
          <el-form-item label="卡別">
            <el-select v-model="form.card_type_id" placeholder="請選擇" clearable>
              <el-option v-for="t in memberTiers" :key="t.id" :label="t.name" :value="t.id" />
            </el-select>
          </el-form-item>
        </div>

        <div class="section-title">聯絡方式</div>
        <el-form-item label="住址電話"><el-input v-model="form.home_phone" /></el-form-item>
        <div class="form-grid">
          <el-form-item label="行動電話"><el-input v-model="form.mobile_phone" /></el-form-item>
          <el-form-item label="公司電話"><el-input v-model="form.office_phone" /></el-form-item>
        </div>
        <el-form-item label="聯絡地址"><el-input v-model="form.contact_address" /></el-form-item>
        <el-form-item label="戶籍地址"><el-input v-model="form.residence_address" /></el-form-item>

        <div class="section-title">會員狀態</div>
        <div class="form-grid">
          <el-form-item label="建檔日"
            ><span>{{ form.created_date }}</span></el-form-item
          >
          <el-form-item label="有效日"><el-input v-model="form.expiry_date" placeholder="YYYYMMDD" /></el-form-item>
        </div>
        <el-form-item label="愛用品牌">
          <el-select v-model="form.brand_ids" multiple placeholder="請選擇品牌" style="width: 100%">
            <el-option v-for="b in brands" :key="b.id" :label="b.name" :value="b.id" />
          </el-select>
        </el-form-item>

        <div class="section-title">消費 / 點數</div>
        <div class="form-grid-3">
          <el-form-item label="消費總額"><el-input-number v-model="form.total_spending" /></el-form-item>
          <el-form-item label="點數"><el-input-number v-model="form.points" /></el-form-item>
          <el-form-item label="消費折數"><el-input-number v-model="form.spending_discount" :min="1" :max="100" /></el-form-item>
        </div>

        <div class="section-title">其他</div>
        <el-form-item label="E-Mail"><el-input v-model="form.email" /></el-form-item>
        <el-form-item label="備註"><el-input v-model="form.note" type="textarea" :rows="2" /></el-form-item>
        <div class="form-grid-3">
          <el-form-item label="列印識別"><el-input-number v-model="form.print_flag" :min="0" /></el-form-item>
          <el-form-item label="信用額度"><el-input-number v-model="form.credit_limit" /></el-form-item>
          <el-form-item label="顯示狀態">
            <el-radio-group v-model="form.is_visible">
              <el-radio :value="true">顯示</el-radio>
              <el-radio :value="false">不顯示</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">取消</el-button>
        <el-button type="primary" @click="submitForm">確認</el-button>
      </template>
    </el-dialog>

    <MemberTransactionDialog v-model="showTxnDialog" :member-id="txnMemberId" :member-code="txnMemberCode" :member-name="txnMemberName" />
  </div>
</template>
