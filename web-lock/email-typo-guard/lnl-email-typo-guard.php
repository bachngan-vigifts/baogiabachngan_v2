<?php
/**
 * Plugin Name: LNL Email Typo Guard (Lock)
 * Description: Bat loi go sai duoi email (gmail.con, gmail.com0, gmaill.com...) o o email khi dang ky, thanh toan, sua tai khoan va form yeu cau in logo. Goi y "Co phai ban muon nhap ...@gmail.com?" ngay duoi o; may chu chan nhung duoi chac chan khong nhan duoc thu. Xoa file nay (hoac tat snippet) de go.
 * Version: 0.3.0
 */
if (!defined('ABSPATH')) { exit; }

final class Lnl_Email_Typo_Guard {

	/** Duoi email pho bien o Viet Nam: dung lam dich de goi y. */
	const COMMON = array(
		'gmail.com', 'yahoo.com', 'yahoo.com.vn', 'hotmail.com', 'outlook.com',
		'outlook.com.vn', 'icloud.com', 'live.com', 'msn.com', 'me.com', 'fpt.vn', 'vnn.vn',
	);

	/** Ten mien de nham. Chi goi y, khong dung danh sach nay de chan. */
	const TYPOS = array(
		'gmai.com' => 'gmail.com', 'gmial.com' => 'gmail.com', 'gamil.com' => 'gmail.com',
		'gmaill.com' => 'gmail.com', 'gmali.com' => 'gmail.com', 'gnail.com' => 'gmail.com',
		'gkail.com' => 'gmail.com', 'gmal.com' => 'gmail.com', 'gmil.com' => 'gmail.com',
		'gmsil.com' => 'gmail.com', 'gmaii.com' => 'gmail.com', 'gmailc.om' => 'gmail.com',
		'gmail.co' => 'gmail.com', 'gmail.cm' => 'gmail.com', 'gmail.om' => 'gmail.com',
		'gmail.vn' => 'gmail.com', 'gmail.com.vn' => 'gmail.com',
		'yaho.com' => 'yahoo.com', 'yahooo.com' => 'yahoo.com', 'yhoo.com' => 'yahoo.com',
		'yaoo.com' => 'yahoo.com', 'yahoo.vn' => 'yahoo.com.vn', 'yahoo.com.vm' => 'yahoo.com.vn',
		'hotmai.com' => 'hotmail.com', 'hotmial.com' => 'hotmail.com', 'hotmal.com' => 'hotmail.com',
		'homail.com' => 'hotmail.com', 'outlok.com' => 'outlook.com', 'outllook.com' => 'outlook.com',
		'iclod.com' => 'icloud.com', 'icoud.com' => 'icloud.com', 'iclould.com' => 'icloud.com',
	);

	/** Duoi cap cao khong ton tai, thuong do go nham ".com". */
	const FAKE_TLDS = array('con', 'cmo', 'cpm', 'vom', 'xom', 'comm', 'coom', 'ocm', 'cim', 'comn', 'coml', 'clm');

	public static function boot() {
		add_filter('woocommerce_registration_errors', array(__CLASS__, 'on_register'), 20, 3);
		add_action('woocommerce_after_checkout_validation', array(__CLASS__, 'on_checkout'), 20, 2);
		add_action('woocommerce_save_account_details_errors', array(__CLASS__, 'on_account'), 20, 2);
		add_action('wp_footer', array(__CLASS__, 'print_script'), 1002);
	}

	/**
	 * Tach email thanh [phan truoc @, duoi] da chuan hoa. Tra null neu khong co dang ten@duoi.
	 *
	 * @return array{0:string,1:string}|null
	 */
	public static function split($email) {
		$email = trim((string) $email);
		$at = strrpos($email, '@');
		if ($at === false || $at === 0 || $at === strlen($email) - 1) { return null; }
		return array(substr($email, 0, $at), mb_strtolower(rtrim(substr($email, $at + 1), '.'), 'UTF-8'));
	}

	/** Duoi dung neu tim duoc, hoac null neu khong co goi y. */
	public static function suggest_domain($domain) {
		$domain = strtolower((string) $domain);
		if ($domain === '' || in_array($domain, self::COMMON, true)) { return null; }
		if (isset(self::TYPOS[$domain])) { return self::TYPOS[$domain]; }
		$fixed = self::fix_tld($domain);
		if ($fixed !== $domain) {
			if (in_array($fixed, self::COMMON, true)) { return $fixed; }
			if (isset(self::TYPOS[$fixed])) { return self::TYPOS[$fixed]; }
			return self::closest($fixed) ?? $fixed;
		}
		return self::closest($domain);
	}

	/** Sua duoi cap cao: bo so/ky tu thua o cuoi (com0, com1), doi duoi gia (con, cpm...) thanh com. */
	private static function fix_tld($domain) {
		$dot = strrpos($domain, '.');
		if ($dot === false) { return $domain; }
		$tld = substr($domain, $dot + 1);
		$clean = preg_replace('/[^a-z]+$/', '', $tld);
		if (in_array($clean, self::FAKE_TLDS, true)) { $clean = 'com'; }
		return $clean === '' ? $domain : substr($domain, 0, $dot + 1) . $clean;
	}

	/** Duoi pho bien gan nhat (sai 1 ky tu voi duoi ngan, 2 ky tu voi duoi dai). */
	private static function closest($domain) {
		$best = null;
		$best_d = PHP_INT_MAX;
		foreach (self::COMMON as $candidate) {
			$d = self::distance($domain, $candidate);
			$limit = strlen($candidate) <= 9 ? 1 : 2;
			if ($d > 0 && $d <= $limit && $d < $best_d) { $best = $candidate; $best_d = $d; }
		}
		return $best;
	}

	/** Khoang cach sua chu (co tinh dao 2 ky tu ke nhau), giong het ban JS. */
	private static function distance($a, $b) {
		$la = strlen($a);
		$lb = strlen($b);
		$d = array();
		for ($i = 0; $i <= $la; $i++) { $d[$i][0] = $i; }
		for ($j = 0; $j <= $lb; $j++) { $d[0][$j] = $j; }
		for ($i = 1; $i <= $la; $i++) {
			for ($j = 1; $j <= $lb; $j++) {
				$cost = $a[$i - 1] === $b[$j - 1] ? 0 : 1;
				$d[$i][$j] = min($d[$i - 1][$j] + 1, $d[$i][$j - 1] + 1, $d[$i - 1][$j - 1] + $cost);
				if ($i > 1 && $j > 1 && $a[$i - 1] === $b[$j - 2] && $a[$i - 2] === $b[$j - 1]) {
					$d[$i][$j] = min($d[$i][$j], $d[$i - 2][$j - 2] + 1);
				}
			}
		}
		return $d[$la][$lb];
	}

	/** Duoi chac chan khong nhan duoc thu: may chu chan. Goi y thoi thi khong chan (vd mail.com). */
	public static function is_blocked_domain($domain) {
		$domain = strtolower((string) $domain);
		// Only known undelegated suffixes, never a whole-domain guess.
		$dot = strrpos($domain, '.');
		if ($dot === false) { return false; }
		$tld = substr($domain, $dot + 1);
		if (in_array($tld, self::FAKE_TLDS, true)) { return true; }
		return (bool) preg_match('/^com[0-9]+$/D', $tld);
	}

	/** Thong bao loi (tieng Viet, da escape) neu email bi chan, null neu cho qua. */
	public static function error_for($email) {
		$parts = self::split($email);
		if ($parts === null) { return null; } // De WooCommerce tu bao loi dinh dang.
		list($local, $domain) = $parts;
		if (!self::is_blocked_domain($domain)) { return null; }
		$msg = sprintf('Địa chỉ email có đuôi "%s" không nhận được thư, vui lòng kiểm tra lại.', esc_html($domain));
		$fix = self::suggest_domain($domain);
		if ($fix) { $msg .= ' ' . sprintf('Có phải bạn muốn nhập %s?', '<strong>' . esc_html($local . '@' . $fix) . '</strong>'); }
		return $msg;
	}

	public static function on_register($errors, $username = '', $email = '') {
		$msg = self::error_for($email);
		if ($msg && is_object($errors) && method_exists($errors, 'add')) { $errors->add('lnl_email_typo', $msg); }
		return $errors;
	}

	public static function on_checkout($data, $errors) {
		$email = is_array($data) && isset($data['billing_email']) ? $data['billing_email'] : '';
		$msg = self::error_for($email);
		if ($msg && is_object($errors) && method_exists($errors, 'add')) {
			$errors->add('lnl_email_typo', $msg, array('id' => 'billing_email'));
		}
	}

	public static function on_account($errors, $user) {
		$email = is_object($user) && isset($user->user_email) ? $user->user_email : '';
		$msg = self::error_for($email);
		if ($msg && is_object($errors) && method_exists($errors, 'add')) { $errors->add('lnl_email_typo', $msg); }
	}

	/** Chi nap o trang tai khoan, thanh toan va trang san pham (form in logo). */
	private static function should_print() {
		if (is_admin()) { return false; }
		$pages = (function_exists('is_account_page') && is_account_page())
			|| (function_exists('is_checkout') && is_checkout() && !(function_exists('is_order_received_page') && is_order_received_page()))
			|| (function_exists('is_product') && is_product());
		return (bool) apply_filters('lnl_email_typo_guard_print', $pages);
	}

	public static function print_script() {
		if (!self::should_print()) { return; }
		$data = array('common' => self::COMMON, 'typos' => self::TYPOS, 'fakeTlds' => self::FAKE_TLDS);
		?>
<style id="lnl-email-typo-style">
.lnl-email-hint{margin:4px 0 10px;font-size:13px;line-height:1.45;color:#714b08}
.lnl-email-hint.is-error{color:#b42318}
.lnl-email-hint button{margin:0 0 0 4px;padding:0;min-height:0;border:0;background:none;color:#245b88;font:inherit;font-weight:600;text-decoration:underline;cursor:pointer;text-transform:none;letter-spacing:0}
.lnl-email-hint[hidden]{display:none!important}
</style>
<script id="lnl-email-typo-script">
(function(){
 if(window.lnlEmailTypoReady)return;window.lnlEmailTypoReady=true;
 var D=<?php echo wp_json_encode($data); ?>;
<?php echo self::js_core(); ?>
 const allowed = [
  'form.checkout input#billing_email[name="billing_email"]',
  'form.woocommerce-form-register input#reg_email[name="email"]',
  'form.woocommerce-EditAccountForm input#account_email[name="account_email"]',
  '#claw-lnl-logo-modal #claw-lnl-quote-form input#claw-lnl-quote-email'
 ].join(',');
 const active = new Map();
 function eligible(input){
  if (!(input instanceof HTMLInputElement) || !input.isConnected || input.type !== 'email' ||
      input.readOnly || input.matches(':disabled,[aria-disabled="true"],[aria-readonly="true"]') ||
      !input.matches(allowed) || input.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') ||
      !input.getClientRects().length || getComputedStyle(input).visibility !== 'visible') return false;
  const form = input.closest('form');
  return input.id === 'claw-lnl-quote-email' ? !form && !input.form : !!form && form === input.form;
 }
 function clear(input){
  const el = active.get(input);
  if (!el) return;
  active.delete(input);
  el.textContent = '';
  el.remove();
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== el.id);
  if (ids.length) input.setAttribute('aria-describedby',ids.join(' '));
  else input.removeAttribute('aria-describedby');
 }
 function correct(event){
  const el = event.currentTarget.parentElement;
  for (const [input,hint] of active) {
   if (hint !== el) continue;
   if (!eligible(input) || !el.isConnected) return clear(input);
   const now = lnlEmailCheck(input.value,D);
   if (!now || now.email !== el.querySelector('strong')?.textContent) return check(input);
   clear(input);
   input.value = now.email;
   for (const type of ['input','change']) input.dispatchEvent(new Event(type,{bubbles:true}));
   if (eligible(input)) input.focus();
   return;
  }
 }
 function check(input){
  if (!eligible(input)) return clear(input);
  const r = lnlEmailCheck(input.value,D);
  if (!r) return clear(input);
  const old = active.get(input);
  if (old?.isConnected && old.querySelector('strong')?.textContent === r.email &&
      old.classList.contains('is-error') === !!r.blocked &&
      (!r.blocked || old.textContent.includes('"'+r.domain+'"'))) return;
  clear(input);
  const el = document.createElement('p');
  el.className = 'lnl-email-hint' + (r.blocked ? ' is-error' : '');
  el.id = 'lnl-email-hint-' + input.id;
  el.setAttribute('role','status');
  el.setAttribute('aria-live','polite');
  const b = document.createElement('strong');
  b.textContent = r.email;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Sửa giúp tôi';
  btn.addEventListener('click',correct);
  el.append((r.blocked ? 'Đuôi "'+r.domain+'" không nhận được thư. ' : '')+'Có phải bạn muốn nhập ',b,'?',btn);
  (input.closest('.form-row,p,.field') || input).after(el);
  active.set(input,el);
  input.setAttribute('aria-describedby',((input.getAttribute('aria-describedby') || '')+' '+el.id).trim());
 }
 function init(){
  for (const type of ['blur','change','input']) document.addEventListener(type,event=>{
   if (event.target instanceof HTMLInputElement && (type !== 'input' || active.has(event.target))) check(event.target);
  },true);
  document.querySelectorAll(allowed).forEach(check);
  new MutationObserver(records=>{
   for (const [input,el] of active) {
    if (!el.isConnected || !eligible(input) || records.some(r=>r.target === input && !['class','style'].includes(r.attributeName))) clear(input);
   }
  }).observe(document.body,{childList:true,subtree:true,attributes:true,
   attributeFilter:['type','readonly','disabled','name','id','class','style','form','hidden','inert','aria-hidden','aria-disabled','aria-readonly']});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
</script>
		<?php
	}

	/** Ham kiem tra thuan (khong dung DOM), dung chung cho trinh duyet va test Node. */
	public static function js_core() {
		return <<<'JS'
 function lnlEmailDist(a,b){var d=[],i,j;for(i=0;i<=a.length;i++){d[i]=[i];}for(j=0;j<=b.length;j++){d[0][j]=j;}for(i=1;i<=a.length;i++){for(j=1;j<=b.length;j++){var c=a[i-1]===b[j-1]?0:1;d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+c);if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);}}return d[a.length][b.length];}
 function lnlEmailClosest(dom,D){var best=null,bd=1e9;D.common.forEach(function(c){var x=lnlEmailDist(dom,c),lim=c.length<=9?1:2;if(x>0&&x<=lim&&x<bd){best=c;bd=x;}});return best;}
 function lnlEmailFixTld(dom,D){var k=dom.lastIndexOf('.');if(k<0)return dom;var t=dom.slice(k+1).replace(/[^a-z]+$/,'');if(D.fakeTlds.indexOf(t)>=0)t='com';return t?dom.slice(0,k+1)+t:dom;}
 function lnlEmailSuggest(dom,D){if(!dom||D.common.indexOf(dom)>=0)return null;if(Object.prototype.hasOwnProperty.call(D.typos,dom))return D.typos[dom];var f=lnlEmailFixTld(dom,D);if(f!==dom){if(D.common.indexOf(f)>=0)return f;if(Object.prototype.hasOwnProperty.call(D.typos,f))return D.typos[f];return lnlEmailClosest(f,D)||f;}return lnlEmailClosest(dom,D);}
 function lnlEmailBlocked(dom,D){var k=dom.lastIndexOf('.');if(k<0)return false;var t=dom.slice(k+1);if(D.fakeTlds.indexOf(t)>=0)return true;return /^com[0-9]+$/.test(t);}
 function lnlEmailCheck(value,D){var v=String(value||'').trim(),at=v.lastIndexOf('@');if(at<1||at===v.length-1)return null;var local=v.slice(0,at),dom=v.slice(at+1).toLowerCase().replace(/\.+$/,'');var s=lnlEmailSuggest(dom,D);if(!s)return null;return {email:local+'@'+s,domain:dom,suggestion:s,blocked:lnlEmailBlocked(dom,D)};}
JS;
	}
}

Lnl_Email_Typo_Guard::boot();
