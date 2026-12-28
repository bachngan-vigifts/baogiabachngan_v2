// Back (nút Back Android / history back) đóng popup trên cùng thay vì đổi trang.
// Mỗi popup modal khi mở thêm một mục history cùng URL; Back đóng popup như Esc
// (sự kiện `cancel` có thể bị chặn khi popup đang bận). Đóng bằng ×/Esc/Huỷ/Lưu thì
// lùi lại đúng mục đã thêm, để Back lần sau lùi trang đúng một bước.
const isModal = dialog => { try { return dialog.matches(':modal'); } catch { return true; } };
const isOpen = dialog => dialog.isConnected && dialog.open;

export function installDialogHistory(win = window) {
  const doc = win.document, history = win.history;
  let stack = [], seq = 0, expected = 0, knownHref = win.location.href;
  // Đóng form rồi chuyển hồ sơ ngay: không để history.go chạy sau điều hướng mới.
  let parked = !!history.state?.closedOrderForm;
  const tokenOf = () => history.state?.crmPopup?.token || 0;
  const stateFor = token => ({ ...(history.state || {}), crmPopup: { token }, closedOrderForm: false });

  // Giống Esc: phát `cancel`; nếu không bị chặn thì đóng. Trả về true khi popup đã đóng.
  function requestClose(dialog) {
    if (!isOpen(dialog)) return true;
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true })) && dialog.open) dialog.close();
    return !isOpen(dialog);
  }

  // Reload restores a history marker, but not the old modal or its stack.
  // Clear the stale marker so closing the next editor cannot skip this page.
  if (tokenOf() && !doc.querySelector('dialog[open]')) {
    history.replaceState({ ...history.state, crmPopup: null }, '');
  }

  function reconcile() {
    let trailing = 0;
    for (let i = stack.length - 1; i >= 0 && !isOpen(stack[i].dialog); i--) trailing++;
    const removedTop = trailing ? stack.at(-1).token : 0;
    const orderForm = trailing === 1 && stack.length === 1 &&
      ['pack-dialog','delivery-dialog'].includes(stack[0].dialog.id);
    stack = stack.filter(entry => isOpen(entry.dialog));
    const added = [...doc.querySelectorAll('dialog[open]')].filter(d => isModal(d) && !stack.some(e => e.dialog === d));
    // Popup này đóng và popup khác mở cùng lúc: dùng lại mục history của popup cũ.
    let reuse = trailing === 1 && added.length > 0 && tokenOf() === removedTop;
    if (orderForm && !added.length && tokenOf() === removedTop) {
      history.replaceState({...history.state, crmPopup:null, closedOrderForm:true}, '');
      parked = true;
      return;
    }
    if (added.length && parked && history.state?.closedOrderForm) { reuse = true; parked = false; }
    for (const dialog of added) {
      const token = ++seq;
      if (reuse) { history.replaceState(stateFor(token), ''); reuse = false; trailing = 0; }
      else history.pushState(stateFor(token), '');
      stack.push({ dialog, token });
    }
    // Chờ hết lượt hiện tại: nếu code vừa đóng popup rồi đổi trang ngay thì không lùi nữa.
    if (trailing) win.setTimeout(() => {
      if (tokenOf() !== removedTop) return;
      expected++; history.go(-trailing);
    }, 0);
  }

  function onPopState() {
    const before = knownHref; knownHref = win.location.href;
    const wasParked = parked;
    parked = !!history.state?.closedOrderForm;
    // Khi bấm Back từ mục đã đóng, bỏ qua mục gốc cùng URL.
    if (wasParked && !parked && before === knownHref && !stack.length && !tokenOf()) {
      history.back();
      return;
    }
    const ours = expected > 0; if (ours) expected--;
    const token = tokenOf();
    stack = stack.filter(entry => isOpen(entry.dialog));
    let closed = false;
    if (!ours) {
      const above = stack.filter(entry => entry.token > token);
      stack = stack.filter(entry => entry.token <= token);
      while (above.length && requestClose(above.at(-1).dialog)) { above.pop(); closed = true; }
      // Popup đang bận từ chối đóng: trả lại các mục history của nó.
      for (const entry of above) { history.pushState(stateFor(entry.token), ''); stack.push(entry); }
      if (above.length) { knownHref = win.location.href; return; }
    }
    // Mục của popup đã đóng (vd. popup đóng kèm đổi trang): đi tiếp về sau một bước.
    if (token && !stack.some(entry => entry.token === token) && (ours || closed || before !== win.location.href)) {
      expected++; history.back();
    }
  }

  const observer = new MutationObserver(records => {
    if (records.some(record => record.target instanceof HTMLDialogElement)) reconcile();
  });
  observer.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  const onHash = () => { knownHref = win.location.href; };
  win.addEventListener('popstate', onPopState);
  win.addEventListener('hashchange', onHash);
  reconcile();
  return () => { observer.disconnect(); win.removeEventListener('popstate', onPopState); win.removeEventListener('hashchange', onHash); };
}
