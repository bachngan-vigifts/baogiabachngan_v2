import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import {totals} from '../../src/modules/quotes/domain/quote-math.ts';
import {orderLinesFromQuote,orderTotals} from '../../src/modules/sales/domain/sales.ts';

test('B2B đổi VAT, số tiền HĐKT và đề nghị tạm ứng theo cùng tổng',async()=>{
  const file=(path:string)=>readFileSync(new URL('../../trial-ui/'+path,import.meta.url));
  for(const name of ['fflate.min.js','contract-document.js'])runInThisContext(file(name).toString());
  const g=globalThis as unknown as {
    fflate:{unzipSync(b:Uint8Array):Record<string,Uint8Array>};
    ContractDocument:{build(o:unknown):Promise<Uint8Array>};
  };
  const doc={type:'B2B' as const,vat:10,rows:[{name:'Bộ mẫu',price:900000,qty:30,discount:10,printFee:85000,taxRate:10}]};
  const lines=orderLinesFromQuote(doc);
  const amounts=orderTotals(lines);
  assert.equal(amounts.total,totals(doc).total);
  for (const [name,documentType] of [['tam-ung','TAM_UNG'],['hdkt','HDKT']]){
    const out=await g.ContractDocument.build({
      quote:{quote_type:'B2B',quote_date:'2026-12-29',customer:{name:'Khách thử'},items:lines,...amounts},
      details:{depositRate:50,paymentDays:5},contractNumber:'THU',documentType,
      templateBytes:file('mau-hop-dong-bach-ngan-'+name+'.docx')
    });
    const text=Buffer.from(g.fflate.unzipSync(out)['word/document.xml']!).toString().replace(/<[^>]+>/g,'');
    assert.ok(text.includes('14.767.500'),name+' '+text.match(/.{0,20}\d[\d.]{6,}.{0,20}/g));
    assert.ok(!text.includes('14.499.000'));
    if(documentType==='HDKT')assert.ok(text.includes('29.535.000'));
  }
});
