// The API verifies both bank movements again when the operator confirms.
export function mountWebRefund(panel, receipt, {api, esc, money, stamp}) {
  const path = '/sepay/transactions/' + encodeURIComponent(receipt.id) + '/web-refunds';
  const button = panel.querySelector('button');
  const body = panel.querySelector('[data-refund-body]');
  button.onclick = async () => {
    button.disabled = true;
    try {
      const state = await api(path);
      body.innerHTML = `<p>Đã đối soát hoàn: <b>${esc(money(receipt.amount-state.remaining))}</b> · Còn có thể đối soát: <b>${esc(money(state.remaining))}</b></p>
        ${state.links.map(r => `<p>SePay ${esc(r.providerId)} · ${esc(money(r.amount))} · ${esc(r.reason)}</p>${state.canVoid ? `<form data-void="${esc(r.id)}"><label>Lý do gỡ<input required maxlength="500" name="reason"></label><button class="btn secondary">Gỡ liên kết</button><span role="status"></span></form>` : ''}`).join('')}
        ${state.remaining > 0 ? '<form><label>Mã SePay của giao dịch tiền ra đã hoàn<input name="provider" required maxlength="200"></label><button class="btn secondary">Kiểm tra khoản hoàn</button></form><div data-confirm-refund></div>' : ''}`;
      for (const form of body.querySelectorAll('[data-void]')) {
        form.onsubmit = async event => {
          event.preventDefault();
          form.querySelector('button').disabled = true;
          try {
            await api(path+'/'+encodeURIComponent(form.dataset.void)+'/void','POST',{reason:form.elements.reason.value.trim()});
            await button.onclick();
          } catch (error) {
            form.querySelector('[role=status]').textContent = error.message;
            form.querySelector('button').disabled = false;
          }
        };
      }
      const lookup = body.querySelector('form:not([data-void])');
      if (!lookup) return;
      const result = body.querySelector('[data-confirm-refund]');
      lookup.oninput = () => result.replaceChildren();
      lookup.onsubmit = async e => {
        e.preventDefault();
        const field = lookup.elements.provider;
        const provider = field.value.trim();
        result.replaceChildren();
        field.disabled = lookup.querySelector('button').disabled = true;
        try {
          const row = await api(path+'?review=1&provider='+encodeURIComponent(provider));
          if (row.reviewRequired) {
            result.innerHTML = `<p>${esc(row.reason)}</p><form data-review-debit>
              <label>Kết luận cho mã SePay ${esc(provider)}<select name="decision" required>
                <option value="">Chọn sau khi đối chiếu</option><option value="available">Chưa dùng để ghi hoàn</option>
                <option value="already_used">Đã dùng để ghi hoàn</option></select></label>
              <label>Căn cứ đối chiếu phiếu cũ<input name="evidence" maxlength="500" required placeholder="Mã phiếu, sao kê hoặc biên bản đã kiểm tra"></label>
              <label><input type="checkbox" required> Tôi đã kiểm tra chứng từ gốc cho mã SePay này.</label>
              <button class="btn secondary">Lưu kết luận đối chiếu</button><p role="status"></p></form>`;
            const review = result.querySelector('form');
            review.onsubmit = async event => {
              event.preventDefault();
              const decision=review.elements.decision.value;
              const submit=review.querySelector('button');
              submit.disabled=field.disabled=lookup.querySelector('button').disabled=true;
              try {
                await api('/sepay/transactions/'+encodeURIComponent(row.debitId)+'/refund-evidence-review','POST',{
                  receiptId:receipt.id,providerId:provider,confirmed:true,decision,evidence:review.elements.evidence.value.trim()
                });
                result.textContent=decision==='available' ? 'Đã lưu kết luận. Bấm Kiểm tra khoản hoàn để tiếp tục.' : 'Đã ghi nhận chứng từ đã dùng.';
              } catch (error) {
                review.querySelector('[role=status]').textContent=error.message;
              } finally { submit.disabled=field.disabled=lookup.querySelector('button').disabled=false; }
            };
            return;
          }
          result.innerHTML = `<p>SePay ${esc(row.providerId)} · ${esc(stamp(row.transactionAt))} · ${esc(money(row.amount))}</p><p>${esc(row.content)}</p>
            <form><label>Lý do hoàn<input name="reason" required maxlength="500"></label>
            <label><input type="checkbox" required> Tôi đã kiểm tra đúng người nhận và khoản tiền đã trả cho đơn này.</label>
            <button class="btn navy">Xác nhận đối soát khoản hoàn</button><p role="status"></p></form>`;
          const confirm = result.querySelector('form');
          const linkId = crypto.randomUUID();
          confirm.onsubmit = async action => {
            action.preventDefault();
            confirm.querySelector('button').disabled = field.disabled = lookup.querySelector('button').disabled = true;
            try {
              await api(path,'POST',{linkId,providerId:row.providerId,amount:row.amount,webOrderId:receipt.webOrderId,
                confirmed:true,reason:confirm.elements.reason.value.trim()});
              await button.onclick();
            } catch (error) {
              confirm.querySelector('[role=status]').textContent = error.message;
              confirm.querySelector('button').disabled = field.disabled = lookup.querySelector('button').disabled = false;
            }
          };
        } catch (error) { result.textContent = error.message; }
        finally { field.disabled = lookup.querySelector('button').disabled = false; }
      };
    } catch (error) { body.textContent = error.message; }
    finally { button.disabled = false; }
  };
}
