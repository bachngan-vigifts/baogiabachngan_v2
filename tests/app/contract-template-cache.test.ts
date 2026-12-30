// Mẫu Word HĐKT được trình duyệt giữ 31 ngày theo URL. Sửa file mẫu mà giữ nguyên `?v=` thì máy nhân viên
// vẫn dùng bản cũ, mã băm lệch hồ sơ → "File mẫu không khớp phiên bản của hồ sơ" (sự cố 30/12/2026 sau #1118).
// Bắt buộc `?v=` là 12 ký tự đầu sha256 của chính file.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

test('mỗi mẫu Word HĐKT có ?v= theo nội dung file', () => {
  const ui = new URL('../../trial-ui/', import.meta.url);
  const source = readFileSync(new URL('contract-document.js', ui), 'utf8');
  const refs = [...source.matchAll(/path:\s*'([\w-]+\.docx)(?:\?v=([\w]+))?'/g)];
  assert.ok(refs.length >= 6, 'không tìm thấy danh sách mẫu Word');
  for (const [, file = "", version] of refs) {
    const hash = createHash('sha256').update(readFileSync(new URL(file, ui))).digest('hex').slice(0, 12);
    assert.equal(version, hash, `${file}: đổi ?v= thành ${hash} (file mẫu đã sửa)`);
  }
});
