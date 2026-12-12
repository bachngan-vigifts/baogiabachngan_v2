import {test} from 'node:test';
import assert from 'node:assert/strict';
import {totalSourceStock} from '../../src/modules/catalog/api/catalogue-library.ts';
test('stock range adds physical stock, outstanding arrivals and supplier quantities once',()=>{
 const f={warehouses:[{onHand:7},{onHand:3}],incoming:{qty:2},supplier:{qty:4}};
 assert.equal(totalSourceStock(f),16);
 assert.equal(totalSourceStock({...f,supplier:null}),null);
 assert.equal(totalSourceStock({...f,incoming:null}),null);
 assert.equal(totalSourceStock({...f,warehouses:[{onHand:null}]}),null);
 assert.equal(totalSourceStock({warehouses:[{onHand:0}],incoming:{qty:0},supplier:{qty:0}}),0);
});
