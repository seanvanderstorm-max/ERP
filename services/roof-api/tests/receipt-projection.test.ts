import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {MAX_RECEIPT_BYTES,parseReceiptMappings,receiptSourceDigest,matchesReceiptSource} from '../src/bulk-import/receipt-projection.js';

const target='00000000-0000-4000-8000-000000000001';
const mapping=(sourceId:string,destinationId=target)=>({sourceId,destinationId});

test('projection accepts mapped, reviewed, planned and count-only receipts without changing IDs',()=>{
 const id=' 001\u0001雪😀 ';
 for(const [kind,receiptKind] of [
  ['customers','bulk-import-v1:customers'],['properties','bulk-import-v1:properties'],
  ['properties','bulk-reviewed-properties-v1'],['properties','bulk-planned-properties-chunk-v1'],
  ['jobs','bulk-import-v1:jobs'],['jobs','bulk-reviewed-jobs-v1'],['jobs','bulk-planned-jobs-chunk-v1']
 ] as const)assert.deepEqual(parseReceiptMappings(kind,receiptKind,{accepted:1,mappings:[mapping(id)]}),[mapping(id)]);
 assert.deepEqual(parseReceiptMappings('customers','bulk-import-v1:customers',{accepted:2}),[]);
 assert.throws(()=>parseReceiptMappings('jobs','bulk-reviewed-jobs-v1',{accepted:1}));
 assert.equal(MAX_RECEIPT_BYTES,512*1024);
});

test('projection fails closed on malformed receipts, identity duplicates and invalid destinations',()=>{
 const bad=[null,[],{}, {accepted:0},{accepted:101},{accepted:1,mappings:[]},
  {accepted:1,mappings:[mapping('')]},{accepted:1,mappings:[mapping(' ')]},
  {accepted:1,mappings:[mapping('x\0y')]},{accepted:1,mappings:[mapping('\ud800')]},
  {accepted:1,mappings:[mapping('x'.repeat(513))]},{accepted:1,mappings:[mapping('a','bad')]},
  {accepted:2,mappings:[mapping('a'),mapping('a','00000000-0000-4000-8000-000000000002')]},
  {accepted:2,mappings:[mapping('a'),mapping('b',target.toUpperCase())]}];
 for(const response of bad)assert.throws(()=>parseReceiptMappings('jobs','bulk-planned-jobs-chunk-v1',response),{code:'SERVICE_UNAVAILABLE'});
 assert.throws(()=>parseReceiptMappings('jobs','bulk-import-v1:properties',{accepted:1}),{code:'SERVICE_UNAVAILABLE'});
});

test('exact UTF-8 digests do not replace collision-safe source comparison',()=>{
 const original=' 001\u0001雪😀 ',sameDigest=receiptSourceDigest(original);
 assert.equal(sameDigest,createHash('sha256').update(Buffer.from(original,'utf8')).digest('hex'));
 assert.notEqual(sameDigest,receiptSourceDigest(original.trim()));
 assert.notEqual(receiptSourceDigest('é'),receiptSourceDigest('e\u0301'));
 assert.equal(matchesReceiptSource({sourceId:original,digest:sameDigest},original),true);
 assert.equal(matchesReceiptSource({sourceId:'another source',digest:sameDigest},original),false);
 assert.equal(matchesReceiptSource({sourceId:original,digest:'0'.repeat(64)},original),false);
 assert.throws(()=>receiptSourceDigest('\ud800'));
});
