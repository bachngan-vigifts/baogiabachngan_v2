import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {aiChatQuestions} from '../../src/modules/ai-chat/schema.ts';
import {sha256Hex} from '../../src/modules/staff/domain/session.ts';

const ok=(r:any,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.data));return r.data;};
/** Giả lập API Claude: ghi lại yêu cầu, trả lời theo kịch bản. Không gọi mạng thật. */
function fakeClaude(reply:(body:any)=>{status?:number;stop_reason?:string;text?:string}){
 const seen:any[]=[];
 const fakeFetch=(async(url:any,init?:RequestInit)=>{
  const body=JSON.parse(String(init?.body));seen.push({url:String(url),headers:new Headers(init?.headers),body});
  const r=reply(body);
  if(r.status&&r.status>=400)return new Response(JSON.stringify({type:'error',error:{type:'api_error',message:'fixture'}}),{status:r.status,headers:{'content-type':'application/json'}});
  return new Response(JSON.stringify({id:'msg_fixture',type:'message',role:'assistant',model:body.model,content:r.text?[{type:'text',text:r.text}]:[],stop_reason:r.stop_reason||'end_turn',stop_sequence:null,usage:{input_tokens:10,output_tokens:10}}),{status:200,headers:{'content-type':'application/json'}});
 }) as typeof fetch;
 return {seen,fetch:fakeFetch};
}

test('Hỏi AI: chưa cấu hình thì 503 và không ghi gì; quyền; lọc dữ liệu nhạy cảm',async()=>{
 const f=await setup();
 assert.equal((await f.call('/ai-chat/questions')).status,401);
 assert.equal((await f.call('/ai-chat/questions',f.ncc)).status,403);
 assert.equal((await f.call('/ai-chat/questions',f.emp,'POST',{question:'Cách tạo đơn đặt hàng từ báo giá?'})).status,503);
 assert.equal((await f.db.select().from(aiChatQuestions)).length,0);
 const ai=fakeClaude(()=>({text:'x'}));f.env.aiHelp={apiKey:'test-key',fetch:ai.fetch};
 for(const question of ['Mật khẩu thử nghiệm của tôi là fixture','Số điện thoại 0901234567 cần hỗ trợ','Tra cứu lương của nhân viên'])assert.equal((await f.call('/ai-chat/questions',f.emp,'POST',{question})).status,422);
 assert.equal(ai.seen.length,0,'câu nhạy cảm không được gửi tới AI');
 assert.equal((await f.call('/ai-chat/questions',f.ncc,'POST',{question:'Cách tạo đơn đặt hàng?'})).status,403);
});

test('Hỏi AI: Claude chỉ trả lời bằng chữ, không có công cụ; mỗi người chỉ thấy câu hỏi của mình; có ngữ cảnh trang và lịch sử',async()=>{
 const f=await setup();
 const ai=fakeClaude(b=>({text:'Bước 1: mở báo giá. Lượt '+b.messages.length}));
 f.env.aiHelp={apiKey:'test-key',fetch:ai.fetch};
 const first=ok(await f.call('/ai-chat/questions',f.emp,'POST',{question:'Cách tạo đơn đặt hàng từ báo giá?',page:'Báo giá <script>'}));
 assert.equal(first.status,'answered');assert.equal(first.answer,'Bước 1: mở báo giá. Lượt 1');
 const req=ai.seen[0];
 assert.match(req.url,/^https:\/\/api\.anthropic\.com\/v1\/messages/);
 assert.ok(req.headers.get('authorization')==='Bearer test-key'||req.headers.get('x-api-key')==='test-key');
 assert.match(req.headers.get('anthropic-beta')||'',/server-side-fallback-2026-07-01/);
 for(const key of ['tools','tool_choice','mcp_servers','container'])assert.equal(key in req.body,false,'không được gửi '+key);
 assert.equal(req.body.model,'claude-opus-5-6');
 assert.match(JSON.stringify(req.body.system),/KHÔNG làm thay nhân viên và không có công cụ nào/);
 assert.match(req.body.messages[0].content,/^\[Nhân viên đang mở trang: Báo giá script\]\nCách tạo đơn đặt hàng/);
 // Câu thứ hai mang theo câu trước làm ngữ cảnh (chỉ của chính người hỏi)
 ok(await f.call('/ai-chat/questions',f.mgr,'POST',{question:'Câu hỏi riêng của quản lý về công nợ?'}));
 const second=ok(await f.call('/ai-chat/questions',f.emp,'POST',{question:'Còn HĐKT thì sao?'}));
 assert.equal(second.answer,'Bước 1: mở báo giá. Lượt 3');
 const third=ai.seen[2].body.messages;assert.equal(third[0].content,'Cách tạo đơn đặt hàng từ báo giá?');assert.equal(third[1].role,'assistant');
 assert.equal(JSON.stringify(third).includes('quản lý về công nợ'),false);
 const mine=ok(await f.call('/ai-chat/questions',f.emp));assert.equal(mine.total,2);assert.ok(mine.items.every((x:any)=>x.status==='answered'));
 const mgr=ok(await f.call('/ai-chat/questions',f.mgr));assert.equal(mgr.total,1);assert.equal(mgr.items[0].question,'Câu hỏi riêng của quản lý về công nợ?');
 const [row]=await f.db.select().from(aiChatQuestions).where(eq(aiChatQuestions.id,first.id));assert.equal(row!.topic,'Báo giá script');assert.equal(row!.callbackTokenHash,null);
 assert.equal(ok(await f.call('/ai-chat/questions?q=khong-co-ket-qua',f.emp)).total,0);
 ok(await f.call('/ai-chat/questions/'+first.id+'/helpful',f.emp,'POST',{}));assert.equal(ok(await f.call('/ai-chat/questions',f.emp)).items.find((x:any)=>x.id===first.id).helpful,1);
});

test('Hỏi AI: lỗi nhà cung cấp hoặc AI từ chối thì lưu "chưa trả lời được", không ném lỗi cho nhân viên',async()=>{
 const f=await setup();let mode='down';
 const ai=fakeClaude(()=>mode==='down'?{status:500}:mode==='refusal'?{stop_reason:'refusal'}:{text:''});
 f.env.aiHelp={apiKey:'test-key',fetch:ai.fetch};
 const a=ok(await f.call('/ai-chat/questions',f.emp,'POST',{question:'Vì sao không duyệt được HĐKT?'}));
 assert.equal(a.status,'failed');assert.match(a.error,/Chưa kết nối được AI/);
 mode='refusal';const b=ok(await f.call('/ai-chat/questions',f.emp,'POST',{question:'Câu hỏi bị từ chối thử nghiệm?'}));assert.equal(b.status,'failed');assert.match(b.error,/không trả lời câu này/);
 mode='empty';const c=ok(await f.call('/ai-chat/questions',f.emp,'POST',{question:'Câu trả lời rỗng thử nghiệm?'}));assert.equal(c.status,'failed');
 const rows=await f.db.select().from(aiChatQuestions);assert.equal(rows.length,3);assert.ok(rows.every(r=>r.status==='failed'&&r.answer===''));
});

test('Câu hỏi cũ còn chờ n8n vẫn nhận callback một lần (tương thích ngược)',async()=>{
 const f=await setup(),token=crypto.randomUUID(),id=crypto.randomUUID(),at=new Date().toISOString();
 await f.db.insert(aiChatQuestions).values({id,question:'Câu hỏi cũ?',topic:'CRM',createdBy:'emp',callbackTokenHash:sha256Hex(token),createdAt:at,updatedAt:at});
 const callback=async(t:string,body:any)=>{const r=await f.router.handle(new Request('https://trial.test/api/staff/integrations/ai-chat/'+id+'/result',{method:'POST',headers:{origin:'https://trial.test',authorization:'Bearer '+t,'content-type':'application/json'},body:JSON.stringify(body)}),f.env);return r.status;};
 assert.equal(await callback(crypto.randomUUID(),{status:'answered',answer:'Sai mã'}),401);
 assert.equal(await callback(token,{status:'answered',answer:''}),422);
 assert.equal(await callback(token,{status:'answered',answer:'Đã trả lời'}),200);
 assert.equal(await callback(token,{status:'answered',answer:'Ghi đè'}),401);
 assert.equal(ok(await f.call('/ai-chat/questions',f.emp)).items[0].answer,'Đã trả lời');
});
