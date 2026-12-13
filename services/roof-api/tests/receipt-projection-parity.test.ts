import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseReceiptMappings,receiptSourceDigest,matchesReceiptSource} from '../src/bulk-import/receipt-projection.js';

// A deliberately small, in-memory model used only to test the qualification
// contract. It is not a persistent projection, backfill, or live read path.
type Kind='customers'|'properties'|'jobs';
type Mapping={sourceId:string;destinationId:string};
type Receipt={key:string;kind:string;response:unknown};
type Entry=Mapping & {digest:string;receiptIdentity:string;ordinal:number};
type Marker={receiptHash:string;entryHash:string;count:number};
type Shadow={processed:Map<string,Marker>;entries:Entry[]};
const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const map=(...mappings:Mapping[])=>({accepted:mappings.length,mappings});
const m=(sourceId:string,n:number):Mapping=>({sourceId,destinationId:uuid(n)});
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');
const receiptIdentity=(receipt:Receipt)=>JSON.stringify([receipt.kind,receipt.key]);

function shadowOf(kind:Kind,receipts:Receipt[]):Shadow{
 const processed=new Map<string,Marker>(),entries:Entry[]=[];
 for(const receipt of receipts){
  const identity=receiptIdentity(receipt);
  if(processed.has(identity))throw Error('duplicate receipt identity');
  // A receipt gets a marker only after the whole receipt validates.
  const mappings=parseReceiptMappings(kind,receipt.kind,receipt.response);
  const pending=mappings.map((value,ordinal)=>({...value,digest:receiptSourceDigest(value.sourceId),receiptIdentity:identity,ordinal}));
  entries.push(...pending);processed.set(identity,{receiptHash:hash(receipt.response),entryHash:hash(pending),count:pending.length});
 }
 return {processed,entries};
}
function checkComplete(receipts:Receipt[],shadow:Shadow){
 const required=new Map(receipts.map(r=>[receiptIdentity(r),r]));
 if(required.size!==receipts.length||required.size!==shadow.processed.size||[...required.keys()].some(id=>!shadow.processed.has(id)))throw Error('incomplete shadow');
 for(const [id,receipt] of required){
  const marker=shadow.processed.get(id)!,entries=shadow.entries.filter(entry=>entry.receiptIdentity===id).sort((a,b)=>a.ordinal-b.ordinal);
  if(marker.receiptHash!==hash(receipt.response)||marker.count!==entries.length||entries.some((entry,i)=>entry.ordinal!==i)||marker.entryHash!==hash(entries))throw Error('incomplete shadow');
 }
 if(shadow.entries.some(entry=>!required.has(entry.receiptIdentity)))throw Error('incomplete shadow');
}
function shadowMatches(receipts:Receipt[],shadow:Shadow,sourceIds:string[],visible:Set<string>){
 checkComplete(receipts,shadow);
 return sourceIds.map(id=>({sourceId:id,matched:shadow.entries.some(entry=>matchesReceiptSource(entry,id)&&visible.has(entry.destinationId))}));
}
// This oracle intentionally does not call the parser or digest implementation.
// It is used only with fixtures known to contain valid receipt shapes.
function directFixtureScan(receipts:Receipt[],sourceIds:string[],visible:Set<string>){
 return sourceIds.map(sourceId=>({sourceId,matched:receipts.some(receipt=>{
  const mappings=(receipt.response as {mappings?:Mapping[]}).mappings;
  return Array.isArray(mappings)&&mappings.some(entry=>entry.sourceId===sourceId&&visible.has(entry.destinationId));
 })}));
}

test('synthetic shadow agrees with independently specified full-scan outcomes',()=>{
 const receipts:Receipt[]=[
  {kind:'bulk-import-v1:customers',key:'count',response:{accepted:3}},
  {kind:'bulk-import-v1:customers',key:'mapped-a',response:map(m(' 001 ',1),m('001',2),m('é',3))},
  {kind:'bulk-import-v1:customers',key:'mapped-b',response:map(m('e\u0301',4),m(' 001 ',5),m('a',6))},
 ];
 const candidate=[' 001 ','001','é','e\u0301','a','missing'];
 const visible=new Set([uuid(2),uuid(3),uuid(4),uuid(5)]);
 const shadow=shadowOf('customers',receipts);
 assert.equal(shadow.processed.size,3,'count-only receipt also needs a marker');
 assert.deepEqual(shadowMatches(receipts,shadow,candidate,visible).map(r=>r.matched),[true,true,true,true,false,false]);
 assert.notEqual(receiptSourceDigest('é'),receiptSourceDigest('e\u0301'));
 assert.equal(receiptSourceDigest(' 001 '),createHash('sha256').update(' 001 ','utf8').digest('hex'));
});

test('all supported property and job receipt modes use the same shadow model',()=>{
 for(const [kind,receiptKinds] of [
  ['properties',['bulk-import-v1:properties','bulk-reviewed-properties-v1','bulk-planned-properties-chunk-v1']],
  ['jobs',['bulk-import-v1:jobs','bulk-reviewed-jobs-v1','bulk-planned-jobs-chunk-v1']],
 ] as const){
  const receipts:Receipt[]=receiptKinds.map((receiptKind,i)=>({kind:receiptKind,key:String(i),response:map(m(`id-${i}`,i+10))}));
  const shadow=shadowOf(kind,receipts);
  assert.deepEqual(shadowMatches(receipts,shadow,['id-0','id-1','id-2','none'],new Set([uuid(10),uuid(11),uuid(12)])).map(r=>r.matched),[true,true,true,false]);
 }
});

test('shadow and independent direct scan agree across repeated synthetic mappings',()=>{
 const receiptKinds=['bulk-import-v1:jobs','bulk-reviewed-jobs-v1','bulk-planned-jobs-chunk-v1'];
 const receipts:Receipt[]=Array.from({length:75},(_,i)=>({
  kind:receiptKinds[i%3]!,key:`file-${i}`,
  response:map(...Array.from({length:4},(_,j)=>m(`opaque-${(i*4+j)%73}`,i*4+j+1))),
 }));
 receipts.push({kind:'bulk-import-v1:jobs',key:'count-only',response:{accepted:4}});
 const ids=Array.from({length:90},(_,i)=>`opaque-${i}`),visible=new Set(Array.from({length:300},(_,i)=>i%3===0?uuid(i+1):'').filter(Boolean));
 assert.deepEqual(shadowMatches(receipts,shadowOf('jobs',receipts),ids,visible),directFixtureScan(receipts,ids,visible));
});

test('a digest collision cannot substitute a different exact original ID',()=>{
 const target='wanted',collision={sourceId:'different',digest:receiptSourceDigest(target),destinationId:uuid(1)};
 assert.equal(matchesReceiptSource(collision,target),false);
 assert.equal(matchesReceiptSource({...collision,sourceId:target},target),true);
 assert.equal(matchesReceiptSource({...collision,sourceId:target,digest:receiptSourceDigest('other')},target),false);
});

test('incomplete, duplicate, or malformed history cannot produce a shadow result',()=>{
 const receipts:Receipt[]=[{kind:'bulk-import-v1:jobs',key:'1',response:{accepted:1}},{kind:'bulk-reviewed-jobs-v1',key:'2',response:map(m('id',1))}];
 const complete=shadowOf('jobs',receipts),incomplete={processed:new Map([...complete.processed].slice(0,1)),entries:complete.entries};
 assert.throws(()=>shadowMatches(receipts,incomplete,['id'],new Set([uuid(1)])),/incomplete/);
 const substitutedMarker={processed:new Map(complete.processed),entries:complete.entries};
 const markerKeys=[...substitutedMarker.processed.keys()];substitutedMarker.processed.set(markerKeys[1]!,substitutedMarker.processed.get(markerKeys[0]!)!);
 assert.throws(()=>shadowMatches(receipts,substitutedMarker,['missing'],new Set()),/incomplete/);
 const omittedMapping={processed:complete.processed,entries:[]};
 assert.throws(()=>shadowMatches(receipts,omittedMapping,['missing'],new Set()),/incomplete/);
 const substitutedMapping={processed:complete.processed,entries:complete.entries.map(entry=>({...entry,sourceId:'different'}))};
 assert.throws(()=>shadowMatches(receipts,substitutedMapping,['missing'],new Set()),/incomplete/);
 const changedReceipt=[receipts[0]!,{...receipts[1]!,response:map(m('changed',1))}];
 assert.throws(()=>shadowMatches(changedReceipt,complete,['missing'],new Set()),/incomplete/);
 assert.throws(()=>shadowOf('jobs',[receipts[0]!,receipts[0]!]),/duplicate/);
 const malformed:Receipt[]=[...receipts,{kind:'bulk-planned-jobs-chunk-v1',key:'3',response:{accepted:1,mappings:[{sourceId:'bad',destinationId:'not-a-uuid'}]}}];
 assert.throws(()=>shadowOf('jobs',malformed));
 assert.throws(()=>shadowOf('jobs',[{kind:'bulk-reviewed-jobs-v1',key:'4',response:{accepted:1}}]));
});

test('synthetic shadow processes more than the former 5,000 receipt limit',()=>{
 const receipts:Receipt[]=Array.from({length:5001},(_,n)=>({kind:'bulk-import-v1:customers',key:String(n).padStart(6,'0'),response:{accepted:1}}));
 receipts.push({kind:'bulk-import-v1:customers',key:'last',response:map(m('late',42))});
 const shadow=shadowOf('customers',receipts);
 assert.equal(shadow.processed.size,5002);
 assert.deepEqual(shadowMatches(receipts,shadow,['late','missing'],new Set([uuid(42)])).map(r=>r.matched),[true,false]);
});
