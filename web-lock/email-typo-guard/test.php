<?php
// Test PHP CLI, khong can WordPress: chay `php web-lock/email-typo-guard/test.php`.
// Du lieu thu la dia chi gia; chi lay mau duoi email tu cac thu bi tra ve (khong dung dia chi khach that).
define('ABSPATH', __DIR__);
$hooks = array();
function add_filter($h, $cb, $p = 10, $n = 1) { global $hooks; $hooks[$h] = $cb; }
function add_action($h, $cb, $p = 10, $n = 1) { global $hooks; $hooks[$h] = $cb; }
function esc_html($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }
class Fake_Errors { public $items = array(); public function add($code, $msg, $data = null) { $this->items[] = array($code, $msg, $data); } }
require __DIR__ . '/lnl-email-typo-guard.php';

$fail = 0;
function ok($cond, $label) { global $fail; echo ($cond ? 'PASS ' : 'FAIL ') . $label . "\n"; if (!$cond) { $fail++; } }

$cases = json_decode(file_get_contents(__DIR__ . '/cases.json'), true);
foreach ($cases as $c) {
	list($local, $domain) = Lnl_Email_Typo_Guard::split($c['email']);
	$s = Lnl_Email_Typo_Guard::suggest_domain($domain);
	$b = Lnl_Email_Typo_Guard::is_blocked_domain($domain);
	ok($s === $c['suggest'] && $b === $c['blocked'], sprintf('%s -> goi y %s, chan %s', $c['email'], var_export($s, true), var_export($b, true)));
}

foreach (array('woocommerce_registration_errors', 'woocommerce_after_checkout_validation', 'woocommerce_save_account_details_errors', 'wp_footer') as $h) {
	ok(isset($hooks[$h]), 'gan hook ' . $h);
}

$e = new Fake_Errors();
Lnl_Email_Typo_Guard::on_register($e, 'u', 'khach@gmail.con');
ok(count($e->items) === 1 && strpos($e->items[0][1], 'khach@gmail.com') !== false, 'dang ky: chan gmail.con va goi y gmail.com');

$e = new Fake_Errors();
Lnl_Email_Typo_Guard::on_register($e, 'u', 'khach@mail.com');
ok(count($e->items) === 0, 'dang ky: mail.com chi goi y, khong chan');

$e = new Fake_Errors();
Lnl_Email_Typo_Guard::on_checkout(array('billing_email' => 'khach@gmail.com0'), $e);
ok(count($e->items) === 1 && $e->items[0][2] === array('id' => 'billing_email'), 'thanh toan: chan gmail.com0, gan vao o billing_email');

$e = new Fake_Errors();
Lnl_Email_Typo_Guard::on_checkout(array('billing_email' => 'khach@gmail.com'), $e);
ok(count($e->items) === 0, 'thanh toan: gmail.com cho qua');

$e = new Fake_Errors();
Lnl_Email_Typo_Guard::on_account($e, (object) array('user_email' => 'a<b>@gmail.con'));
ok(count($e->items) === 1 && strpos($e->items[0][1], '<b>') === false, 'sua tai khoan: chan va escape noi dung');

$e = new Fake_Errors();
Lnl_Email_Typo_Guard::on_register($e, 'u', 'khong-co-a-cong');
ok(count($e->items) === 0, 'sai dinh dang de WooCommerce tu bao');

foreach (Lnl_Email_Typo_Guard::TYPOS as $domain => $target) {
    $e = new Fake_Errors();
    $email = 'local@' . $domain;
    Lnl_Email_Typo_Guard::on_register($e, 'u', $email);
    Lnl_Email_Typo_Guard::on_checkout(array('billing_email' => $email), $e);
    ok(!$e->items && Lnl_Email_Typo_Guard::suggest_domain($domain) === $target, 'suggest only ' . $domain);
}
if ($fail) { fwrite(STDERR, "$fail test hong\n"); exit(1); }
echo "OK\n";
