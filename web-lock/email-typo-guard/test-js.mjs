// So khop ban JS (chay tren trinh duyet) voi ban PHP tren cung bo case. Chay: node web-lock/email-typo-guard/test-js.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const dir = new URL('.', import.meta.url).pathname;
const php = `define('ABSPATH',1);function add_filter(){}function add_action(){}require '${dir}lnl-email-typo-guard.php';
echo json_encode(['core'=>Lnl_Email_Typo_Guard::js_core(),'data'=>['common'=>Lnl_Email_Typo_Guard::COMMON,'typos'=>Lnl_Email_Typo_Guard::TYPOS,'fakeTlds'=>Lnl_Email_Typo_Guard::FAKE_TLDS]]);`;
const { core, data } = JSON.parse(execFileSync('php', ['-r', php], { encoding: 'utf8' }));
const check = new Function('D', core + '\nreturn function(v){return lnlEmailCheck(v,D);};')(data);
const cases = JSON.parse(readFileSync(dir + 'cases.json', 'utf8'));
for (const c of cases) {
  const r = check(c.email);
  const local = c.email.slice(0, c.email.lastIndexOf('@'));
  if (c.suggest === null) assert.equal(r, null, c.email);
  else assert.deepEqual({ email: r.email, blocked: r.blocked }, { email: local + '@' + c.suggest, blocked: c.blocked }, c.email);
  console.log('PASS', c.email, '->', r ? `${r.email}${r.blocked ? ' (chan)' : ' (goi y)'}` : 'khong goi y');
}
for (const v of ['', 'abc', '@gmail.com', 'abc@']) assert.equal(check(v), null, 'bo qua: ' + v);
console.log('OK');
