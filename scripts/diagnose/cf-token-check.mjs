// CHỈ ĐỌC: thử các token Cloudflare có trong GitHub secrets (không in token): có hợp lệ không, thấy zone locknlockonline.com không, đọc được cài đặt cache / luật cache / Page Rules không.
const cands = ['CLOUDFLARE_API_TOKEN', 'CF_API_TOKEN', 'CLOUDFLARE_TOKEN', 'CLOUDFLARE_ZONE_TOKEN', 'CF_TOKEN'];
for (const name of cands) {
  const t = (process.env[name] || '').trim(); if (!t) { console.log(`${name}: không có`); continue; }
  const api = async p => { const r = await fetch('https://api.cloudflare.com/client/v4/' + p, { headers: { Authorization: `Bearer ${t}` } }); const j = await r.json().catch(() => ({})); return { ok: !!j.success, err: (j.errors || []).map(e => e.message).join('; ').slice(0, 90), r: j.result }; };
  const v = await api('user/tokens/verify');
  console.log(`\n${name}: dài ${t.length} ký tự; verify=${v.ok ? 'hợp lệ (' + (v.r?.status || '') + ')' : 'LỖI ' + v.err}`);
  const z = await api('zones?name=locknlockonline.com'); const zid = z.r?.[0]?.id;
  console.log(`  zone locknlockonline.com: ${zid ? 'thấy' : 'KHÔNG thấy ' + z.err}`);
  if (!zid) continue;
  for (const [n, p] of [['Browser Cache TTL', `zones/${zid}/settings/browser_cache_ttl`], ['Luật cache (Cache Rules)', `zones/${zid}/rulesets/phases/http_request_cache_settings/entrypoint`], ['Page Rules', `zones/${zid}/pagerules`], ['Luật WAF', `zones/${zid}/rulesets/phases/http_request_firewall_custom/entrypoint`], ['Purge cache (chỉ kiểm quyền, không xoá)', `zones/${zid}/settings/development_mode`]]) {
    const x = await api(p); let d = '';
    if (x.ok && n === 'Browser Cache TTL') d = ` giá trị=${x.r?.value}, sửa được=${x.r?.editable}`;
    if (x.ok && n.startsWith('Luật cache')) d = ` ${(x.r?.rules || []).length} luật: ` + (x.r?.rules || []).map(r => `${r.description || '(không tên)'} [browser_ttl=${JSON.stringify(r.action_parameters?.browser_ttl || null)}, edge_ttl=${JSON.stringify(r.action_parameters?.edge_ttl?.mode || null)}]`).join(' | ').slice(0, 600);
    if (x.ok && n === 'Page Rules') d = ` ${(x.r || []).length} luật: ` + (x.r || []).map(r => r.targets?.[0]?.constraint?.value + ' -> ' + (r.actions || []).map(a => a.id + '=' + JSON.stringify(a.value)).join(',')).join(' | ').slice(0, 500);
    console.log(`  ${n}: ${x.ok ? 'đọc được' : 'KHÔNG ' + x.err}${d}`);
  }
}
