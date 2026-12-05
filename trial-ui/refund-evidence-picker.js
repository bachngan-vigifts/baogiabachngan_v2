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
      if (!Array.isArray(candidates) || candidates.some(row => typeof row?.id !== 'string' || !row.id || typeof row.label !== 'string' || !row.label)) return;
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

// Each mounted form owns its reads and selections. A late response cannot populate a new context.
export function bindRefundEvidence(api, path, context, inputs) {
  const picker = refundEvidencePicker();
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Tải lại nguồn chứng từ';
  picker.box.append(retry);
  let generation = 0, loaded = '', mode = '', seenActive = false;
  function query() {
    const params = context();
    if (params === null) return null; // No transfer in this action.
    if (Object.values(params).some(value => !value) ||
        ('amount' in params && (!Number.isSafeInteger(Number(params.amount)) || Number(params.amount) <= 0))) return '';
    const search = new URLSearchParams(params).toString();
    return path + '/refund-evidence' + (search ? '?' + search : '');
  }
  async function refresh() {
    const token = ++generation, url = query();
    mode = loaded = '';
    picker.reset();
    picker.box.hidden = url === null;
    if (!url) return;
    const current = () => token === generation && url === query();
    try {
      const ready = await api('/refund-evidence/readiness');
      if (!current() || ready?.version !== 1) return;
      if (ready.mode === 'legacy') {
        if (seenActive) return;
        picker.box.querySelector('[role=status]').textContent = 'Chế độ chuyển tiếp: ghi theo mã tham chiếu hiện có.';
      } else {
        if (ready.mode !== 'active') return;
        seenActive = true;
        const rows = await api(url);
        if (!current() || rows?.version !== 1 || rows.mode !== 'active' || typeof rows.allowExternal !== 'boolean') return;
        picker.setOptions(rows);
      }
      loaded = url;
      mode = ready.mode;
    } catch { /* reset above keeps the transfer blocked until a successful reload */ }
  }
  for (const input of inputs.filter(Boolean)) input.addEventListener(input.tagName === 'INPUT' ? 'input' : 'change', refresh);
  retry.onclick = refresh;
  void refresh();
  function values() {
    const url = query();
    if (url === null) return {};
    if (!url || loaded !== url) throw Error('Chưa xác minh được nguồn chứng từ. Kiểm tra thông tin và tải lại.');
    return mode === 'legacy' ? {} : picker.values();
  }
  return { box: picker.box, values, async submit(send) {
    const fields = values();
    const url = query(), token = generation;
    try {
      if (url !== null) {
        const ready = await api('/refund-evidence/readiness');
        if (ready?.version !== 1 || ready.mode !== mode || token !== generation || url !== query() ||
            JSON.stringify(fields) !== JSON.stringify(values())) {
          throw Error('Trạng thái chứng từ đã đổi. Kiểm tra lại trước khi ghi hoàn.');
        }
      }
      return await send(fields);
    }
    catch (error) {
      if (error?.code === 'REFUND_UI_REFRESH_REQUIRED') seenActive = true;
      if (query() !== null) void refresh();
      throw error;
    }
  } };
}
