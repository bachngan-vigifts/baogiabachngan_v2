import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {orderedMobileNavKeys}=await import(new URL('../../trial-ui/mobile-design.js',import.meta.url).href);
const sidebar=readFileSync(new URL('../../trial-ui/index.html',import.meta.url),'utf8').split('<aside')[1]!.split('</aside>')[0]!;
const keys=[...sidebar.matchAll(/data-nav="([^"]+)"/g)].map(m=>m[1]!);
const expected=[
 'pos','quotes','orders','contracts','products','product-custody','order-products','trips','assigned',
 'cashbook','cash','sepay','accounting','receivables',
 'customers','care','stock-requests',
 'tasks','dashboard','flow','feedback','ai-chat',
 'kho','deliveries','stock-lookup','transfers','stock-moves','inventory','stocktake','packing','receiving',
 'early-requests','purchases','suppliers',
 'finance','profit','shift-reports','store-reports','weekly-reports','monthly-reports','staff','payroll','permissions',
];
test('mobile footer matches V0 functional order, retaining all sidebar destinations and the warehouse home',()=>{
 assert.deepEqual(orderedMobileNavKeys(keys),expected);
 assert.deepEqual(new Set(orderedMobileNavKeys(keys)),new Set(keys));
 assert.equal(orderedMobileNavKeys(keys).length,keys.length);
});
test('sidebar order does not reorder mobile groups; products follows contracts',()=>{
 assert.deepEqual(orderedMobileNavKeys([...keys].reverse()),expected);
 assert.deepEqual(orderedMobileNavKeys(keys).slice(0,7),['pos','quotes','orders','contracts','products','product-custody','order-products']);
 assert.deepEqual(orderedMobileNavKeys(keys).filter((key:string)=>key!=='product-custody').slice(0,6),['pos','quotes','orders','contracts','products','order-products'],'existing destinations retain their relative order');
});
test('employees and accountants see only allowed links in the same V0 order',()=>{
 for(const visible of [[],['tasks','receivables','purchases','cashbook','cash','customers','suppliers'],['kho','receiving','stocktake','stock-lookup'],['orders','customers','care','quotes']]){
  assert.deepEqual(orderedMobileNavKeys(visible),expected.filter(key=>visible.includes(key)));
 }
});
test('future permitted destinations remain reachable and duplicate entries are removed',()=>{
 assert.deepEqual(orderedMobileNavKeys(['future','orders','orders','cashbook','future']),['orders','cashbook','future']);
});
const {groupMobileNav,MOBILE_NAV_GROUPS}=await import(new URL('../../trial-ui/mobile-design.js',import.meta.url).href);
test('menu chân trang gom theo chức năng: đủ trang, đúng thứ tự, chỉ nhóm có quyền; trang mới vào "Khác"',()=>{
 const groups=groupMobileNav(keys);
 assert.deepEqual(groups.map((g:any)=>g.label),['Bán hàng','Tiền','Khách hàng','Công việc','Kho','Mua hàng','Quản trị']);
 assert.deepEqual(groups.flatMap((g:any)=>g.items),expected,'gom lại vẫn đủ mọi trang, theo thứ tự cũ');
 assert.deepEqual(groups[0].items,['pos','quotes','orders','contracts','products','product-custody','order-products','trips','assigned']);
 const sale=groupMobileNav(['orders','customers','care','quotes','tasks']);
 assert.deepEqual(sale.map((g:any)=>[g.key,g.items]),[['sell',['quotes','orders']],['customers',['customers','care']],['work',['tasks']]]);
 assert.deepEqual(groupMobileNav(['future','orders']).map((g:any)=>[g.label,g.items]),[['Bán hàng',['orders']],['Khác',['future']]]);
 assert.equal(new Set(MOBILE_NAV_GROUPS.flatMap((g:any)=>g.keys)).size,MOBILE_NAV_GROUPS.flatMap((g:any)=>g.keys).length,'mỗi trang thuộc đúng một nhóm');
});

test('shift reports is an Administration destination and only appears when permission-visible',()=>{
 const groups=groupMobileNav(['tasks','pos','orders','shift-reports']);
 assert.deepEqual(groups.find((g:any)=>g.key==='work')?.items,['tasks']);
 assert.deepEqual(groups.find((g:any)=>g.key==='admin')?.items,['shift-reports']);
 assert.deepEqual(groups.find((g:any)=>g.key==='sell')?.items,['pos','orders']);
 assert.equal(groupMobileNav(['tasks','orders']).some((g:any)=>g.items.includes('shift-reports')),false);
 assert.match(sidebar,/href="#\/shift-reports" data-nav="shift-reports"/);
});

test('finance, profit and reports belong to Administration in both menus without changing access markers',()=>{
 const group=(id:string)=>sidebar.match(new RegExp(`<section class="nav-group" aria-labelledby="${id}">([\\s\\S]*?)</section>`))?.[1]||'';
 const admin=group('nav-group-6'),work=group('nav-group-0');
 const moved=['finance','profit','shift-reports','store-reports','weekly-reports','monthly-reports'];
 assert.deepEqual(groupMobileNav(moved).map((g:any)=>[g.key,g.items]),[['admin',moved]]);
 for(const key of moved){
  assert.ok(admin.includes(`href="#/${key}" data-nav="${key}"`),key+' remains reachable in Administration');
  assert.ok(!work.includes(`data-nav="${key}"`),key+' leaves Work');
 }
 for(const key of ['finance','profit'])assert.match(admin,new RegExp(`<a class="nav manager-only" href="#/${key}" data-nav="${key}" hidden>`));
 for(const key of moved.slice(2))assert.match(admin,new RegExp(`<a class="nav" href="#/${key}" data-nav="${key}" hidden>`),'employee reports must not gain a Manager-only restriction');
 assert.deepEqual(groupMobileNav(['tasks','weekly-reports','monthly-reports']).map((g:any)=>[g.key,g.items]),[['work',['tasks']],['admin',['weekly-reports','monthly-reports']]]);
 assert.equal(groupMobileNav(['tasks','quotes']).some((g:any)=>g.key==='admin'),false,'no Administration group when no destination is permitted');
 for(const key of ['tasks','dashboard','flow','feedback','ai-chat'])assert.ok(work.includes(`data-nav="${key}"`));
});

test('custody stays next to products and only appears for permission-visible destinations',()=>{
 assert.deepEqual(orderedMobileNavKeys(['product-custody','products']),['products','product-custody']);
 assert.deepEqual(groupMobileNav(['products','product-custody']).map((g:any)=>[g.key,g.items]),[['sell',['products','product-custody']]]);
 assert.equal(groupMobileNav(['products','orders']).some((g:any)=>g.items.includes('product-custody')),false);
 assert.match(sidebar,/href="#\/product-custody" data-nav="product-custody"/);
});

test('SePay is only included in the money group when the destination is permission-visible',()=>{
 assert.deepEqual(groupMobileNav(['cash','sepay']).map((g:any)=>[g.key,g.items]),[['money',['cash','sepay']]]);
 assert.equal(groupMobileNav(['cash','tasks']).some((g:any)=>g.items.includes('sepay')),false);
 assert.match(sidebar,/href="#\/sepay" data-nav="sepay" hidden/);
});

 test('accounting is in Money only when the permission-filtered sidebar includes it',()=>{
 assert.deepEqual(groupMobileNav(['accounting','cash','sepay']).map((g:any)=>[g.key,g.items]),[['money',['cash','sepay','accounting']]]);
 assert.equal(groupMobileNav(['cash','tasks']).some((g:any)=>g.items.includes('accounting')),false);
 assert.match(sidebar,/href="#\/accounting" data-nav="accounting" hidden/);
 });

 test('Chat AI stays in Work only when the authenticated sidebar exposes it',()=>{
 assert.deepEqual(groupMobileNav(['ai-chat','tasks']).map((g:any)=>[g.key,g.items]),[['work',['tasks','ai-chat']]]);
 assert.equal(groupMobileNav(['tasks']).some((g:any)=>g.items.includes('ai-chat')),false);
 assert.deepEqual(orderedMobileNavKeys(['ai-chat','feedback','orders']),['orders','feedback','ai-chat']);
 });

test('Sale Admin worklist appears only in the permitted sales group and preserves existing order',()=>{
 const previous=expected.filter(k=>k!=='assigned');
 assert.deepEqual(orderedMobileNavKeys(keys.filter(k=>k!=='assigned')),previous);
 assert.deepEqual(groupMobileNav(['assigned','contracts','orders']).map((g:any)=>[g.key,g.items]),
   [['sell',['orders','contracts','assigned']]]);
 assert.deepEqual(groupMobileNav(['contracts','orders']).map((g:any)=>g.items),[['orders','contracts']]);
});

const {mobileFooter,footerSlotFor,navKeyForHash,navKeyForRoute}=await import(new URL('../../trial-ui/mobile-design.js',import.meta.url).href);
test('chân trang điện thoại đúng 5 ô: Trang chủ, Bán hàng, Kho, Tiền, Thêm; nhóm còn lại nằm trong "Thêm" theo thứ tự cũ',()=>{
 const slots=mobileFooter(keys);
 assert.deepEqual(slots.map((s:any)=>s.label),['Trang chủ','Bán hàng','Kho','Tiền','Thêm']);
 const more=slots.at(-1);
 assert.deepEqual(more.sections.map((g:any)=>g.label),['Khách hàng','Công việc','Mua hàng','Quản trị']);
 assert.deepEqual(new Set(slots.flatMap((s:any)=>s.items).filter((k:string)=>k!=='home')),new Set(keys),'mọi trang vẫn truy cập được');
});
test('nhóm không có quyền thì ẩn (không để ô trống), thứ tự ô giữ ổn định',()=>{
 assert.deepEqual(mobileFooter(['orders','customers','care','quotes','tasks']).map((s:any)=>s.key),['home','sell','more']);
 assert.deepEqual(mobileFooter(['cash','kho','orders']).map((s:any)=>s.key),['home','sell','stock','money']);
 assert.deepEqual(mobileFooter(['kho','receiving'],{home:false}).map((s:any)=>s.key),['stock']);
});
test('route → ô tô sáng: Công nợ thuộc Tiền, Lịch giao thuộc Kho, trang chi tiết theo trang danh sách, POS thuộc Bán hàng',()=>{
 const slots=mobileFooter(keys),slot=(hash:string)=>footerSlotFor(slots,navKeyForHash(hash));
 assert.equal(slot('#/receivables?q=1'),'money');
 assert.equal(slot('#/deliveries'),'stock');
 assert.equal(slot('#/pos'),'sell');
 assert.equal(slot('#/quotes/abc'),'sell');
 assert.equal(slot('#/contracts/x/approve'),'sell');
 assert.equal(slot('#/home'),'home');
 assert.equal(slot('#/care'),'more');
 assert.equal(slot('#/members/emp?month=2026-12'),'more');
 assert.equal(navKeyForRoute('packing','slip-1'),'tasks');
 assert.equal(navKeyForRoute('packing',undefined),'packing');
 assert.equal(navKeyForRoute('members','emp'),'staff');
});
test('thanh bên máy tính: Lịch giao nằm trong nhóm Kho, Công nợ trong nhóm Tiền',()=>{
 const group=(id:string)=>sidebar.match(new RegExp(`<section class="nav-group" aria-labelledby="${id}">([\\s\\S]*?)</section>`))?.[1]||'';
 assert.ok(group('nav-group-3').includes('data-nav="deliveries"'));
 assert.ok(!group('nav-group-1').includes('data-nav="deliveries"'));
 assert.ok(group('nav-group-4').includes('data-nav="receivables"'));
});
