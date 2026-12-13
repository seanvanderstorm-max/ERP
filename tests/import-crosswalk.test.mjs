import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCustomerCrosswalk,resolvePropertyCustomerIds,assertCustomerCrosswalkTargets} from '../src/lib/import-crosswalk.mjs';

const tenant='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',entity='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const first='cccccccc-cccc-4ccc-8ccc-cccccccccccc',second='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const scope={tenantId:tenant,entityId:entity};
const fixture=()=>({format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256:'a'.repeat(64),tenantId:tenant,entityId:entity,mappings:[{sourceId:' 001 ',destinationId:first.toUpperCase()},{sourceId:'001',destinationId:second}]});
const bytes=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));

test('exact opaque source IDs resolve only to their selected destination candidates',()=>{
 const crosswalk=parseCustomerCrosswalk(bytes(fixture()),scope);
 const source={headers:['customerRef','street'],rows:[[' 001 ','A'],['001','B'],['001 ','C'],['','D']]};
 const out=resolvePropertyCustomerIds(source,0,crosswalk);
 assert.deepEqual(out.ids,[first,second,null,null]);assert.deepEqual(out.errors.map(e=>e.row),[4,5]);
 assert.equal(source.rows[0][0],' 001 ');assert.equal(crosswalk.get(' 001 '),first);
});
test('crosswalk requires correct kind, scope, format, exact keys and valid UUIDs',()=>{
 for(const mutate of [
  x=>x.kind='properties',x=>x.format='wrong',x=>x.tenantId=second,x=>x.entityId=second,x=>x.fileSha256='bad',
  x=>x.extra=true,x=>x.mappings[0].extra=true,x=>x.mappings[0].destinationId='bad',x=>x.mappings[0].sourceId='   ',
 ]){const item=fixture();mutate(item);assert.throws(()=>parseCustomerCrosswalk(bytes(item),scope));}
 assert.throws(()=>parseCustomerCrosswalk(bytes(fixture()),{tenantId:tenant,entityId:second}));
});
test('duplicate source IDs and duplicate destination UUIDs fail closed',()=>{
 let item=fixture();item.mappings[1].sourceId=' 001 ';assert.throws(()=>parseCustomerCrosswalk(bytes(item),scope));
 item=fixture();item.mappings[1].destinationId=first;assert.throws(()=>parseCustomerCrosswalk(bytes(item),scope));
});
test('rejects ambiguous JSON keys including decoded and nested duplicates',()=>{
 const raw=JSON.stringify(fixture());assert.throws(()=>parseCustomerCrosswalk(bytes(raw.replace('"kind":"customers"','"kind":"customers","\\u006bind":"customers"')),scope));
 assert.throws(()=>parseCustomerCrosswalk(bytes(raw.replace('"sourceId":" 001 "','"sourceId":" 001 ","sourceId":"other"')),scope));
});
test('rejects malformed UTF-8, excessive bytes, invalid mappings and excessive depth',()=>{
 assert.throws(()=>parseCustomerCrosswalk(new Uint8Array([0xc3,0x28]),scope));
 assert.throws(()=>parseCustomerCrosswalk(new Uint8Array(5*1024*1024+1),scope));
 let x=fixture();x.mappings=[];assert.throws(()=>parseCustomerCrosswalk(bytes(x),scope));
 x=fixture();x.mappings=Array.from({length:10001},(_,i)=>({sourceId:String(i),destinationId:first}));assert.throws(()=>parseCustomerCrosswalk(bytes(x),scope));
 assert.throws(()=>parseCustomerCrosswalk(bytes('['.repeat(65)+'0'+']'.repeat(65)),scope));
});
test('scoped customer verification rejects missing, duplicate and disabled targets',()=>{
 const records=[{id:first,disabledAt:null},{id:second,disabledAt:null}];
 assert.doesNotThrow(()=>assertCustomerCrosswalkTargets([first,second],records));
 assert.throws(()=>assertCustomerCrosswalkTargets([first,null],records));
 assert.throws(()=>assertCustomerCrosswalkTargets([first],[]));
 assert.throws(()=>assertCustomerCrosswalkTargets([first],[{id:first,disabledAt:'2026-01-01'}]));
 assert.throws(()=>assertCustomerCrosswalkTargets([first],[{id:first}]));
 assert.throws(()=>assertCustomerCrosswalkTargets([first],[...records,{id:first,disabledAt:null}]));
});
