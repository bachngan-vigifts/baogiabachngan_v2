// CHỈ ĐỌC: log lỗi PHP của web Minh Long (thư mục web Minh Long nằm trong thư mục web Lock) và các file liên quan đăng nhập/cache. Che tên tài khoản, đường dẫn, IP, email.
const rawBase = process.env.CPANEL_BASE_URL.trim(), user = process.env.CPANEL_USERNAME.trim(), token = process.env.CPANEL_API_TOKEN.trim(), lock = process.env.LOCKNLOCK_DOCROOT.trim().replace(/\/+$/, '');
const root = `${lock}/minhlongonline.com`;
const b = new URL(/^https?:\/\//i.test(rawBase) ? rawBase : `https://${rawBase}`); if (!b.port) b.port = '2083';
const H = { Authorization: `cpanel ${user}:${token}` };
const red = t => String(t).split(root).join('<ml>').split(lock).join('<lock>').split(user).join('<che>').replace(/\/home\d*\/[^/\s"']+/g, '/home/<che>').replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>');
const ls = async d => ((await (await fetch(`${b.origin}/execute/Fileman/list_files?dir=${encodeURIComponent(d)}&include_mime=0&showdotfiles=1`, { headers: H })).json()).data || []);
const rd = async (d, f) => String((await (await fetch(`${b.origin}/execute/Fileman/get_file_content?dir=${encodeURIComponent(d)}&file=${encodeURIComponent(f)}`, { headers: H })).json())?.data?.content ?? '');
const top = await ls(root); const wc = await ls(`${root}/wp-content`);
console.log('wp-content Minh Long: ' + wc.filter(f => /object-cache|advanced-cache|debug\.log|mu-plugins/.test(f.file)).map(f => `${f.file}${f.type === 'file' ? ' ' + Math.round(f.size / 1024) + 'KB ' + new Date(f.mtime * 1000).toISOString() : ''}`).join(', '));
const mu = await ls(`${root}/wp-content/mu-plugins`); console.log('mu-plugins Minh Long: ' + mu.map(f => f.file).join(', '));
for (const [d, f] of [[root, 'error_log'], [`${root}/wp-content`, 'debug.log'], [`${root}/wp-admin`, 'error_log']]) {
  const it = (d === root ? top : d.endsWith('wp-content') ? wc : await ls(d)).find(x => x.file === f); if (!it) { console.log(`${f} (${red(d)}): không có`); continue; }
  console.log(`\n${red(d)}/${f}: ${Math.round(it.size / 1024)}KB sửa ${new Date(it.mtime * 1000).toISOString()}`);
  if (it.size > 1000000) { console.log('  quá lớn để đọc'); continue; }
  const L = (await rd(d, f)).split('\n').filter(Boolean); const recent = L.filter(l => /0[5-9]-Dec-2026|Dec-2026/.test(l)).slice(-25);
  const kinds = {}; for (const l of L.slice(-400)) { const k = red(l.replace(/^\[[^\]]*\]\s*/, '').replace(/\d+/g, 'N')).slice(0, 150); kinds[k] = (kinds[k] || 0) + 1; }
  for (const [k, v] of Object.entries(kinds).sort((a, b2) => b2[1] - a[1]).slice(0, 12)) console.log(`  ${v}x ${k}`);
  console.log('  -- gần nhất:'); for (const l of (recent.length ? recent : L.slice(-10))) console.log('  ' + red(l).slice(0, 220));
}
