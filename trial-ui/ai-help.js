/**
 * Nút "Hỏi AI" nổi trên mọi trang (thay trang Chat cùng AI cũ).
 * - Nhân viên kéo nút đi đâu cũng được (chuột hoặc ngón tay); thả ra nút nép vào cạnh gần nhất,
 *   vị trí nhớ theo máy (localStorage chỉ lưu cạnh + tỉ lệ chiều cao, không lưu dữ liệu nào khác).
 * - Bấm nút mở khung hỏi đáp. Nhân viên hỏi, AI chỉ trả lời bằng chữ; máy chủ không cho AI công cụ nào.
 */
export const AI_HELP_POS_KEY = 'crm.aiHelpFab.v1';
export const FAB_SIZE = 52, FAB_MARGIN = 10, DRAG_THRESHOLD = 6;

/** Giữ nút trong màn hình, chừa thanh dưới (điện thoại). */
export function clampFab({ x, y }, { width, height, bottomReserve = 0, topReserve = 0, leftInset = 0 }) {
  const minX = FAB_MARGIN + leftInset, maxX = Math.max(minX, width - FAB_SIZE - FAB_MARGIN);
  const maxY = Math.max(FAB_MARGIN + topReserve, height - bottomReserve - FAB_SIZE - FAB_MARGIN);
  return { x: Math.min(Math.max(x, minX), maxX), y: Math.min(Math.max(y, FAB_MARGIN + topReserve), maxY) };
}
/** Thả nút: nép vào cạnh trái/phải gần nhất (cạnh trái tính từ mép menu bên trên máy tính), giữ chiều cao theo tỉ lệ để xoay màn hình vẫn đúng chỗ. */
export function snapFab({ x, y }, view) {
  const side = x + FAB_SIZE / 2 < ((view.leftInset || 0) + view.width) / 2 ? 'left' : 'right';
  const c = clampFab({ x, y }, view);
  const span = Math.max(1, view.height - (view.bottomReserve || 0) - FAB_SIZE - 2 * FAB_MARGIN - (view.topReserve || 0));
  return { side, ratio: Math.min(1, Math.max(0, (c.y - FAB_MARGIN - (view.topReserve || 0)) / span)) };
}
export function fabPoint(saved, view) {
  const span = Math.max(0, view.height - (view.bottomReserve || 0) - FAB_SIZE - 2 * FAB_MARGIN - (view.topReserve || 0));
  const x = saved.side === 'left' ? FAB_MARGIN + (view.leftInset || 0) : view.width - FAB_SIZE - FAB_MARGIN;
  return clampFab({ x, y: FAB_MARGIN + (view.topReserve || 0) + span * saved.ratio }, view);
}
export function readSavedFab(storage) {
  try {
    const v = JSON.parse(storage?.getItem(AI_HELP_POS_KEY) || 'null');
    if (v && (v.side === 'left' || v.side === 'right') && Number.isFinite(v.ratio)) return { side: v.side, ratio: Math.min(1, Math.max(0, v.ratio)) };
  } catch { /* vị trí hỏng: dùng mặc định */ }
  return null;
}
/** Chữ trả lời: đã escape; chỉ đổi **đậm** và xuống dòng. */
export function formatAnswer(text, esc) {
  return esc(text).replace(/\*\*([^*\n]{1,200})\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
}

const EXAMPLES = ['Cách tạo đơn đặt hàng từ báo giá?', 'Vì sao em không duyệt được HĐKT?', 'Kho đóng thiếu hàng thì bấm gì?'];
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a8 8 0 0 1 0 16H7l-4 3v-6.5A8 8 0 0 1 12 3z"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 16.5h.01"/></svg>';

export function initAiHelp({ api, toast, esc, fmtDate, pageLabel = () => '', win = window, doc = document }) {
  const fab = doc.createElement('button');
  fab.type = 'button'; fab.id = 'ai-help-fab'; fab.className = 'ai-help-fab'; fab.hidden = true;
  fab.setAttribute('aria-label', 'Hỏi trợ lý AI (kéo để di chuyển)'); fab.title = 'Hỏi trợ lý AI · kéo để di chuyển';
  fab.setAttribute('aria-haspopup', 'dialog'); fab.innerHTML = ICON + '<span>Hỏi AI</span>';
  const panel = doc.createElement('section');
  panel.id = 'ai-help-panel'; panel.className = 'ai-help-panel'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Hỏi trợ lý AI');
  panel.innerHTML = `<header class="ai-help-head"><span class="ai-help-avatar" aria-hidden="true">${ICON}</span><div><h2>Hỏi trợ lý AI</h2><p>Hướng dẫn thao tác và cách sửa lỗi. AI không thao tác thay bạn.</p></div><button type="button" class="icon-btn" data-close aria-label="Đóng">×</button></header>
    <div class="ai-help-list" data-list aria-live="polite"></div>
    <form class="ai-help-form" data-form><textarea name="question" rows="2" maxlength="3000" required placeholder="Hỏi cách làm hoặc dán thông báo lỗi…" aria-label="Câu hỏi"></textarea><button class="btn primary" data-send>Gửi</button>
    <small>Không nhập mật khẩu, số tài khoản, lương thưởng hay thông tin khách. Chưa chắc thì hỏi lại quản lý.</small></form>`;
  doc.body.append(fab, panel);
  const list = panel.querySelector('[data-list]'), form = panel.querySelector('[data-form]'), input = form.question, send = panel.querySelector('[data-send]');
  let items = [], loaded = false, busy = false, saved = readSavedFab(win.localStorage);

  const view = () => {
    const css = win.getComputedStyle(doc.documentElement), nav = parseFloat(css.getPropertyValue('--nav-h'));
    const narrow = win.innerWidth <= 860, side = narrow ? null : doc.querySelector('aside.sidebar');
    const leftInset = side && side.offsetParent !== null ? Math.max(0, Math.round(side.getBoundingClientRect().right)) : 0;
    return { width: win.innerWidth, height: win.innerHeight, bottomReserve: narrow ? (Number.isFinite(nav) ? nav : 62) : 0, topReserve: narrow ? 56 : 0, leftInset };
  };
  const obstacles = () => ['#chat-launcher', '#quick-lookup'].map(s => doc.querySelector(s)).filter(el => el && !el.hidden && el.offsetParent !== null).map(el => el.getBoundingClientRect());
  /** Không đè nút tin nhắn / tra giá: đẩy lên trên chúng. */
  function avoid(p) {
    let { x, y } = p;
    for (let i = 0; i < 3; i++) {
      const hit = obstacles().find(r => x < r.right + 6 && x + FAB_SIZE > r.left - 6 && y < r.bottom + 6 && y + FAB_SIZE > r.top - 6);
      if (!hit) break; y = hit.top - FAB_SIZE - 12;
    }
    return clampFab({ x, y }, view());
  }
  function place(p) { const v = view(); fab.style.left = p.x + 'px'; fab.style.top = p.y + 'px'; fab.dataset.side = p.x + FAB_SIZE / 2 < (v.leftInset + v.width) / 2 ? 'left' : 'right'; }
  function applySaved() {
    const v = view();
    if (saved) return place(avoid(fabPoint(saved, v)));
    place(avoid({ x: v.width - FAB_SIZE - FAB_MARGIN - 12, y: v.height - v.bottomReserve - FAB_SIZE - 96 }));
  }

  // Kéo thả: dùng Pointer Events cho cả chuột và cảm ứng; kéo quá 6px mới tính là kéo (chạm nhẹ = mở khung).
  let drag = null, justDragged = false;
  fab.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const r = fab.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, moved: false };
    fab.setPointerCapture?.(e.pointerId);
  });
  fab.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_THRESHOLD) return;
    drag.moved = true; fab.classList.add('dragging');
    place(clampFab({ x: e.clientX - drag.ox, y: e.clientY - drag.oy }, view()));
    e.preventDefault();
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved; drag = null; fab.classList.remove('dragging');
    if (!moved) return;
    justDragged = true; setTimeout(() => { justDragged = false; }, 0);
    const r = fab.getBoundingClientRect();
    saved = snapFab({ x: r.left, y: r.top }, view());
    try { win.localStorage?.setItem(AI_HELP_POS_KEY, JSON.stringify(saved)); } catch { /* chế độ riêng tư: chỉ nhớ trong phiên */ }
    applySaved();
  };
  fab.addEventListener('pointerup', endDrag);
  fab.addEventListener('pointercancel', endDrag);
  fab.addEventListener('click', e => { if (justDragged) { e.preventDefault(); return; } panel.hidden ? open() : close(); });
  win.addEventListener('resize', () => { if (!fab.hidden) applySaved(); });

  function bubble(x) {
    const failed = x.status === 'failed' || x.status === 'needs_review';
    const answer = x.status === 'pending' ? '<p class="ai-help-wait">AI đang trả lời…</p>'
      : failed ? `<p class="ai-help-error">${esc(x.error || 'AI chưa trả lời được, thử lại sau.')}</p>`
      : `<p>${formatAnswer(x.answer || '', esc)}</p>`;
    return `<div class="ai-help-q"><p>${esc(x.question)}</p>${x.createdAt ? `<time>${esc(fmtDate(x.createdAt))}</time>` : ''}</div><div class="ai-help-a">${answer}</div>`;
  }
  function render() {
    list.innerHTML = items.length ? items.map(bubble).join('')
      : `<div class="ai-help-empty"><p>Bạn cần làm gì trên CRM? Hỏi em cách làm, hoặc dán thông báo lỗi để em giải thích.</p>${EXAMPLES.map(q => `<button type="button" class="chip" data-example="${esc(q)}">${esc(q)}</button>`).join('')}</div>`;
    list.querySelectorAll('[data-example]').forEach(b => b.onclick = () => { input.value = b.dataset.example; input.focus(); });
    list.scrollTop = list.scrollHeight;
  }
  async function load() {
    const data = await api('/ai-chat/questions', 'GET', undefined, { fresh: true });
    items = (data.items || []).slice().reverse(); loaded = true; render();
  }
  function open() {
    panel.hidden = false; panel.dataset.side = fab.dataset.side || 'right';
    panel.style.left = panel.dataset.side === 'left' && win.innerWidth > 700 ? (view().leftInset + 16) + 'px' : ''; fab.classList.add('active'); fab.setAttribute('aria-expanded', 'true');
    if (!loaded) { list.innerHTML = '<p class="ai-help-wait">Đang tải…</p>'; load().catch(e => { list.innerHTML = ''; toast(e.message || 'Không tải được hỏi đáp.', 'err'); render(); }); }
    else render();
    setTimeout(() => input.focus({ preventScroll: true }), 0);
  }
  function close() { panel.hidden = true; fab.classList.remove('active'); fab.setAttribute('aria-expanded', 'false'); }
  panel.querySelector('[data-close]').onclick = () => { close(); fab.focus(); };
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); fab.focus(); } });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  form.onsubmit = async e => {
    e.preventDefault();
    const question = input.value.trim(); if (!question || busy) return;
    busy = true; send.disabled = true;
    const temp = { question, status: 'pending' }; items.push(temp); render(); input.value = '';
    try {
      const r = await api('/ai-chat/questions', 'POST', { question, page: pageLabel() });
      Object.assign(temp, { id: r.id, status: r.status, answer: r.answer || '', error: r.error || '', createdAt: new Date().toISOString() });
    } catch (err) {
      items.pop(); input.value = question; toast(err.message || 'Không gửi được câu hỏi.', 'err');
    } finally { busy = false; send.disabled = false; render(); }
  };

  // Hiện nút khi đã đăng nhập (cùng lúc với nút tin nhắn), ẩn khi đăng xuất.
  const launcher = doc.getElementById('chat-launcher');
  const sync = () => { const show = !!launcher && !launcher.hidden; fab.hidden = !show; if (show) applySaved(); else { close(); items = []; loaded = false; } };
  if (launcher) new win.MutationObserver(sync).observe(launcher, { attributes: true, attributeFilter: ['hidden'] });
  sync();
  return { open: () => { if (!fab.hidden) open(); }, close };
}
