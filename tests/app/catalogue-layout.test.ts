// @ts-nocheck
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultState,restoreState,makeSlides,validateProduct} from '../../trial-ui/catalogue/core.js';
test('4/8 pagination preserves groups and drops singleton tails',()=>{
 const s=defaultState();s.products=Array.from({length:10},(_,i)=>validateProduct({id:String(i),name:'Máy xay '+i,sku:String(i),brand:'Elmich',category:'Máy xay',regular:1000000,discount:0,fee:15000}));s.selected=s.products.map(p=>p.id);
 const counts=()=>makeSlides(s).filter(p=>p.type==='products').map(p=>p.items.length);
 assert.deepEqual(counts(),[4,4,2]);s.settings.productsPerPage=8;assert.deepEqual(counts(),[8,2]);assert.equal(restoreState(s).settings.productsPerPage,8);s.selected.pop();assert.deepEqual(counts(),[8]);s.settings.productsPerPage=123;assert.equal(restoreState(s).settings.productsPerPage,4);
});


import {cleanCatalogueQuote} from '../../src/modules/catalog/domain/catalogue-quote.ts';
test('shared quotes retain 8 layout and older quotes default to 4',()=>{const s=defaultState();const p=validateProduct({name:'Máy xay',sku:'001',brand:'Elmich',category:'Máy xay',regular:1000000,discount:0,fee:15000});s.products=[p];s.selected=[p.id];s.settings.productsPerPage=8;assert.equal(cleanCatalogueQuote(s).settings.productsPerPage,8);delete s.settings.productsPerPage;assert.equal(cleanCatalogueQuote(s).settings.productsPerPage,4);s.settings.productsPerPage=12;assert.throws(()=>cleanCatalogueQuote(s));});



test('six products paginate and survive local/shared quote restore with separate text edits',()=>{
 const s=defaultState();s.products=Array.from({length:14},(_,i)=>validateProduct({id:String(i),name:'Bộ trà '+i,sku:String(i),brand:'Minh Long',category:'Bộ trà',regular:1000000,discount:10,fee:15000}));s.selected=s.products.map(p=>p.id);s.settings.productsPerPage=6;
 const pages=()=>makeSlides(s).filter(p=>p.type==='products');
 assert.deepEqual(pages().map(p=>p.items.length),[6,6,2]);assert.equal(restoreState(s).settings.productsPerPage,6);assert.equal(cleanCatalogueQuote(s).settings.productsPerPage,6);
 s.selected.pop();assert.deepEqual(pages().map(p=>p.items.length),[6,6]);
});

test('unchecked budget dividers fill pages across groups in selection order',()=>{
 const s=defaultState();
 Object.assign(s.settings,{cover:false,closing:false,dividers:false,selectionSort:'manual'});
 s.products=Array.from({length:9},(_,i)=>validateProduct({id:String(i),sku:String(i),name:'Bình '+i,brand:i%2?'Minh Long':'LocknLock',category:'Nhóm '+i,regular:100000*(i+1),discount:0,fee:0}));
 for(const [size,count,expected] of [[4,7,[4,3]],[6,7,[6,1]],[8,9,[8,1]],[4,1,[1]]]){
  s.settings.productsPerPage=size;
  s.selected=s.products.slice(0,count).map(p=>p.id).reverse();
  const slides=makeSlides(s);
  assert.deepEqual(slides.map(p=>p.items.length),expected);
  assert.deepEqual(slides.flatMap(p=>p.items.map(i=>i.id)),s.selected);
  assert.ok(slides.every(p=>p.type==='products'&&p.band===undefined));
 }
});
