import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name: string) => readFileSync(new URL('../../trial-ui/' + name, import.meta.url), 'utf8');

test('Back đóng popup: cơ chế dùng chung được nạp cùng dialog-layout, không qua app.js', () => {
  const init = read('dialog-layout-init.js');
  assert.match(init, /import \{ installDialogHistory \} from '\.\/dialog-history\.js'/);
  assert.match(init, /installDialogHistory\(\);/);
  assert.match(read('index.html'), /<script type="module" src="dialog-layout-init\.js"><\/script>/);
});

test('Back đóng popup như Esc: phát cancel có thể chặn, giữ trạng thái history của trang', () => {
  const source = read('dialog-history.js');
  // Popup đang bận chặn đóng bằng preventDefault() trên `cancel`, giống phím Esc.
  assert.match(source, /new Event\('cancel', \{ cancelable: true \}\)/);
  // Giữ crmPageBack (nút "Trở lại") khi thêm mục history của popup.
  assert.match(source, /\.\.\.\(history\.state \|\| \{\}\), crmPopup/);
  // Chỉ popup modal; không theo dõi popup thường (menu, show()).
  assert.match(source, /:modal/);
});
