<script setup>
defineProps({
  signatureFields: { type: Array, default: () => [] },
  note: { type: String, default: '貨到後如有任何問題，請於3日內通知本公司，逾期恕不受理，謝謝！' },
})
</script>

<template>
  <div class="print-page-footer">
    <table v-if="signatureFields.length" class="signature-table">
      <tr>
        <template v-for="field in signatureFields" :key="field">
          <td class="sig-label">{{ field }}</td>
          <td class="sig-space"></td>
        </template>
      </tr>
    </table>
    <div v-if="note" class="note-line">備註: {{ note }}</div>
  </div>
</template>

<style scoped>
.print-page-footer {
  margin-top: 20px;
}

.signature-table {
  width: 100%;
  border-collapse: collapse;
}

.signature-table td {
  border: 1px solid #333;
  height: 44px;
}

.sig-label {
  width: 56px;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 2px;
  vertical-align: middle;
}

.note-line {
  font-size: 10px;
  color: #333;
  margin-top: 4px;
  font-weight: 600;
}
</style>
