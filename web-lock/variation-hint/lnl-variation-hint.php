<?php
/**
 * Plugin Name: Lock Missing Variation Guidance
 * Version: 1.0.0
 */
defined('ABSPATH') || exit;
add_action('wp_footer', function(){
 if(is_admin() || !is_product() || strtolower((string)wp_parse_url(home_url('/'),PHP_URL_HOST))!=='locknlockonline.com')return;
?>
<style id="lnl-variation-hint-style">
.product-info.lnl-variation-hint-root{position:relative}
.lnl-variation-hint{margin:8px 0 12px;padding:9px 12px;border:1px solid #e7c56a;border-radius:6px;background:#fff9e9;color:#714b08;font-size:14px;line-height:1.5}
.lnl-variation-hint[hidden],.lnl-variation-guard[hidden]{display:none!important}
button.lnl-variation-guard{position:absolute!important;z-index:6;margin:0!important;padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;min-height:0!important;max-width:none!important;cursor:pointer;opacity:1!important}
button.lnl-variation-guard:focus-visible{outline:3px solid #245b88!important;outline-offset:2px}
.lnl-variation-hint-focus{outline:2px solid #d7a32d;outline-offset:4px}
</style>
<script id="lnl-variation-hint-script">
(function(){
 if(window.lnlVariationHintReady)return;window.lnlVariationHintReady=true;
 function init(){
 const form=Array.from(document.querySelectorAll('.product-info form.variations_form')).find(f=>!f.closest('.product-lightbox,.sticky-add-to-cart'));
 if(!form)return;const root=form.closest('.product-info');root.classList.add('lnl-variation-hint-root');
 const fields=Array.from(form.querySelectorAll('.variations select[name^="attribute_"]'));if(!fields.length)return;
 const notice=document.createElement('p');notice.className='lnl-variation-hint';notice.id='lnl-missing-variation-note';notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');notice.hidden=true;
 const table=form.querySelector('.variations');table.after(notice);
 let frame=0;
 function missing(){return fields.filter(s=>!s.value);}
 function names(ms){return ms.map(s=>s.closest('tr')?.querySelector('label')?.textContent.trim().replace(/[:*]$/,'').trim()||'tùy chọn');}
 function message(ms){return 'Vui lòng chọn '+names(ms).join(', ').toLocaleLowerCase('vi')+' trước khi mua, thêm vào giỏ hàng hoặc tính giá in/khắc logo.';}
 function explain(e){const ms=missing();if(!ms.length){schedule();return;}e.preventDefault();e.stopImmediatePropagation();notice.hidden=false;notice.textContent=message(ms);
 const row=ms[0].closest('tr')||table;row.classList.add('lnl-variation-hint-focus');row.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});
 const focus=row.querySelector('.ux-swatch:not([aria-disabled="true"]),.ml-variation-choice:not(:disabled),select');if(focus)focus.focus({preventScroll:true});
 }
 const controls=Array.from(root.querySelectorAll('.single_add_to_cart_button,.ux-buy-now-button,.claw-lnl-logo-calc__open')).filter(b=>!b.closest('.sticky-add-to-cart'));
 const pairs=controls.map(button=>{const proxy=document.createElement('button');proxy.type='button';proxy.className='lnl-variation-guard';proxy.hidden=true;proxy.setAttribute('aria-label',button.textContent.trim()+' — chọn tùy chọn sản phẩm trước');proxy.setAttribute('aria-describedby',notice.id);proxy.addEventListener('click',explain);root.append(proxy);return {button,proxy,selector:button.matches('.claw-lnl-logo-calc__open')?'.claw-lnl-logo-calc__open':button.matches('.ux-buy-now-button')?'.ux-buy-now-button':'.single_add_to_cart_button'};});
 function sync(){frame=0;const ms=missing();notice.hidden=!ms.length;if(ms.length&&notice.textContent!==message(ms))notice.textContent=message(ms);
 if(!ms.length)root.querySelectorAll('.lnl-variation-hint-focus').forEach(e=>e.classList.remove('lnl-variation-hint-focus'));
 const r=root.getBoundingClientRect();pairs.forEach(pair=>{const current=Array.from(root.querySelectorAll(pair.selector)).find(b=>!b.closest('.sticky-add-to-cart')&&b.getClientRects().length&&getComputedStyle(b).visibility!=='hidden');if(current&&current!==pair.button){pair.button=current;ro.observe(current);}const {button,proxy}=pair;const b=button.getBoundingClientRect();const visible=ms.length&&b.width>0&&b.height>0&&getComputedStyle(button).visibility!=='hidden';proxy.hidden=!visible;
 if(visible){proxy.style.left=(b.left-r.left+root.scrollLeft-root.clientLeft)+'px';proxy.style.top=(b.top-r.top+root.scrollTop-root.clientTop)+'px';proxy.style.width=b.width+'px';proxy.style.height=b.height+'px';}
 });
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(sync);}
 form.addEventListener('change',schedule);
 form.addEventListener('submit',function(e){if(missing().length)explain(e);},true);
 if(window.jQuery)window.jQuery(form).on('woocommerce_variation_has_changed.lnlHint found_variation.lnlHint reset_data.lnlHint show_variation.lnlHint hide_variation.lnlHint',schedule);
 const ro=new ResizeObserver(schedule);ro.observe(root);pairs.forEach(p=>ro.observe(p.button));window.addEventListener('resize',schedule);
 new MutationObserver(records=>{if(records.some(r=>Array.from(r.addedNodes).some(n=>n.nodeType===1&&(n.matches('.claw-lnl-logo-calc,.claw-lnl-logo-calc__open,.single_add_to_cart_button,.ux-buy-now-button')||n.querySelector('.claw-lnl-logo-calc__open,.single_add_to_cart_button,.ux-buy-now-button')))))schedule();}).observe(root,{childList:true,subtree:true});sync();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
</script>
<?php
},1001);
