// Read only the generated block in CRM notes. Keep free text and the saved plan intact.
const route = / · (#\/(?:purchases\?mode=incoming&request=|purchases\/|transfers\/)[a-zA-Z0-9_-]+)$/;
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const amount = value => Number(value.replaceAll('.','').replace(',','.'));
const fmt = n => n.toLocaleString('vi-VN',{maximumFractionDigits:3});
const types = new Map([
  ['Phiếu xin giao trước chung · Nháp','Xin giao trước'],
  ['Đơn mua NCC · Nháp','Đặt mua NCC'],
  ['Phiếu xin hàng · Chờ duyệt','Điều chuyển'],
  ['Đặt hàng NCC','Đặt mua NCC'],
  ['Xin hàng từ kho khác','Điều chuyển'],
  ['Hàng đang chờ về · Xin giao trước','Xin giao trước']
]);
function describe(origin) {
  const href = origin.match(route)?.[1] || '';
  const label = origin.replace(route,'').replace(/ · Chưa tạo yêu cầu$/,'');
  // Remaining quantities belong to the entire purchase, not this allocation.
  const match = label.match(/^(?:(.+?) · )?(DMH_[^ ·]+) · (.+) · (\d{2}\/\d{2}\/\d{4}|Chưa hẹn) · còn [\d.,]+$/);
  if(!match)return {href,label};
  const [,ref,dmh,supplier,date]=match;
  return {href,label:supplier,order:[ref,dmh,date==='Chưa hẹn'?date:'NCC hẹn '+date].filter(Boolean).join(' · ')};
}
export function sourceLineHtml(note) {
  const {href,label,order}=describe(note);
  if(!href)return esc(note);
  return esc([order,label].filter(Boolean).join(' · '))+' · '+link(href);
}
function link(href) {
  return href ? `<a href="${esc(href)}" target="_blank" rel="noopener">Mở phiếu</a>` : '';
}
function parse(note) {
  const header=/^KẾ HOẠCH NGUỒN HÀNG · (.+)\r?\nKho bán: (.+)\r?\n/m.exec(note);
  if(!header)return null;
  const groups=new Map(), warehouse=header[2];
  let sku, hasSupply=false, tail='';
  function add(kind,label,href,order,qty,unit,state) {
    const key=JSON.stringify([kind,href,label,state]);
    if(!groups.has(key))groups.set(key,{kind,label,href,state,rows:new Map(),totals:new Map()});
    const g=groups.get(key);
    if(!g.rows.has(order))g.rows.set(order,[]);
    g.rows.get(order).push({sku,qty,unit});
    g.totals.set(unit,(g.totals.get(unit)||0)+qty);
    hasSupply=true;
  }
  const lines=note.slice(header.index+header[0].length).split(/\r?\n/);
  for(const [i,line] of lines.entries()){
    const stock=line.match(/^(.+?): lấy từ (.+) (\d{1,3}(?:\.\d{3})*(?:,\d+)?) (.+)$/);
    if(stock&&stock[2]===warehouse){
      if(sku&&!hasSupply)return null;
      sku=stock[1];hasSupply=false;
      if(amount(stock[3]))add('Lấy tại kho',warehouse,'','',amount(stock[3]),stock[4],'');
      continue;
    }
    const part=line.match(/^\s+(.+?): (\d{1,3}(?:\.\d{3})*(?:,\d+)?) (.+?) · (.+)$/);
    if(!part||!types.has(part[1])){
      if(line.includes(': lấy từ ')||/^\s+/.test(line))return null;
      tail=lines.slice(i).join('\n');break;
    }
    const {href,label,order}=describe(part[4]);
    if(!sku||!amount(part[2])||(!href&&!part[4].endsWith(' · Chưa tạo yêu cầu')))return null;
    add(types.get(part[1]),label,href,order||'',amount(part[2]),part[3],href?part[1].split(' · ').at(-1):'Chưa tạo yêu cầu');
  }
  if(!hasSupply)return null;
  const prefix=note.slice(0,header.index).trimEnd();
  return {prefix,tail,quote:header[1],warehouse,groups:[...groups.values()].sort((a,b)=>Number(Boolean(a.state))-Number(Boolean(b.state)))};
}
const total=g=>[...g.totals].map(([unit,n])=>fmt(n)+' '+unit).join(' + ');
const title=g=>[g.kind,g.label,g.state].filter(Boolean).join(' · ');
export function sourceSummaryText(note) {
  const plan=parse(note);
  if(!plan)return note;
  const groups=plan.groups.flatMap(g=>[
    title(g)+' — '+total(g),
    ...[...g.rows].map(([order,items])=>(order?order+' — ':'')+items.map(i=>i.sku+' × '+fmt(i.qty)+' '+i.unit).join('  •  '))
  ]);
  return [plan.prefix,'Kế hoạch nguồn hàng · '+plan.quote+' · Kho bán: '+plan.warehouse,...groups,plan.tail].filter(Boolean).join('\n');
}
export function sourceSummaryHtml(note) {
  const plan=parse(note);
  if(!plan)return '';
  const free=text=>text?`<div class="source-free">${esc(text)}</div>`:'';
  const groups=plan.groups.map(g=>{
    const rows=[...g.rows].map(([order,items])=>`<div class="source-set">
      ${order?`<span>${esc(order)}</span>`:''}
      <div>${items.map(i=>`<span class="source-item"><b>${esc(i.sku)}</b> <span>${fmt(i.qty)} ${esc(i.unit)}</span></span>`).join('')}</div>
    </div>`).join('');
    return `<section class="source-block"><header><strong>${esc(g.kind)}</strong><span>${esc(g.label)}</span>
      ${g.state?`<small>${esc(g.state)}</small>`:''}<b>${esc(total(g))}</b>${link(g.href)}</header>${rows}</section>`;
  }).join('');
  return `${free(plan.prefix)}<div class="source-summary"><div><strong>Kế hoạch nguồn hàng</strong> · ${esc(plan.quote)}<span class="source-destination">Kho bán: ${esc(plan.warehouse)}</span></div>${groups}</div>${free(plan.tail)}`;
}
