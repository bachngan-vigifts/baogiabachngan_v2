// The caller supplies only candidates authorized by the server for the current refund.
// Reset on every change of drawer, shift, amount, refund, or method, before loading options.
export function refundEvidencePicker() {
  const box = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = 'Chứng từ chuyển khoản hoàn tiền';
  const kind = document.createElement('select');
  kind.setAttribute('aria-label', 'Nguồn chứng từ');
  kind.append(new Option('Chọn nguồn chứng từ', ''), new Option('Chứng từ ngoài SePay', 'external'), new Option('Tiền ra SePay', 'sepay'));
  const debit = document.createElement('select');
  debit.setAttribute('aria-label', 'Giao dịch tiền ra SePay');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  box.append(legend, kind, debit, status);

  function update() {
    debit.hidden = kind.value !== 'sepay';
    if (debit.hidden) debit.value = '';
    status.textContent = kind.disabled ? 'Chưa sẵn sàng xác minh chứng từ hoàn chuyển khoản.'
      : kind.value === 'external' ? 'Kiểm tra chứng từ ngoài SePay và nhập mã giao dịch trên phiếu.'
      : kind.value === 'sepay' ? 'Đối chiếu ngày, số tiền và nội dung trước khi chọn giao dịch.' : '';
  }
  function reset() {
    kind.value = '';
    kind.disabled = true;
    debit.replaceChildren(new Option('Chọn giao dịch', ''));
    update();
  }
  reset();
  kind.addEventListener('change', update);
  return {
    box, reset,
    // Local view model only. API version, authorization and search contract belong to the caller.
    setOptions({ allowExternal, candidates }) {
      reset();
      if (!Array.isArray(candidates) || candidates.some(row => !row?.id || !row.label)) return;
      for (const row of candidates) debit.append(new Option(row.label, row.id));
      kind.options[1].disabled = allowExternal !== true;
      kind.options[2].disabled = candidates.length === 0;
      kind.disabled = kind.options[1].disabled && kind.options[2].disabled;
      update();
    },
    values() {
      const option = kind.selectedOptions[0];
      if (!kind.disabled && option && !option.disabled) {
        if (kind.value === 'external') return { evidenceKind: 'external' };
        if (kind.value === 'sepay' && debit.value) return { evidenceKind: 'sepay', sepayDebitId: debit.value };
      }
      throw Error('Chưa chọn được chứng từ hoàn chuyển khoản.');
    },
  };
}
