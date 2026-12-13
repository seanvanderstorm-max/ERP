import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectionPendingScope,collectionPendingTarget,newCollectionPending,armCollectionPending,readCollectionPending,clearCollectionPending} from '../src/lib/claim-collection-pending.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ctx={subject:'CaseSensitiveMember',tenantId:id(1),entityId:id(2)},claim={id:id(3),jobId:id(4)};
function fakeStorage(){const map=new Map();return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};}
function useStorage(t,value){const old=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value});t.after(()=>{if(old)Object.defineProperty(globalThis,'sessionStorage',old);else delete globalThis.sessionStorage;});}

test('markers contain no raw scope or business values and survive a same-scope remount',async t=>{
 const storage=fakeStorage();useStorage(t,storage);const scope=await collectionPendingScope(ctx,claim),marker=await newCollectionPending(scope,{requestKey:id(8),record:null,claimRevision:2});
 armCollectionPending(scope,marker);assert.deepEqual(readCollectionPending(await collectionPendingScope(ctx,claim)),marker);
 const stored=[...storage.map].flat().join(' ');for(const value of [ctx.subject,ctx.tenantId,ctx.entityId,claim.id,claim.jobId,'private payer'])assert.equal(stored.includes(value),false);
 assert.notEqual(await collectionPendingScope({...ctx,subject:'casesensitivemember'},claim),scope);
 assert.notEqual(await collectionPendingScope(ctx,{...claim,id:id(9)}),scope);
 clearCollectionPending(scope,marker);assert.equal(readCollectionPending(scope),null);
});

test('an existing, altered, malformed or inaccessible marker fails closed',async t=>{
 const storage=fakeStorage();useStorage(t,storage);const scope=await collectionPendingScope(ctx,claim),marker=await newCollectionPending(scope,{requestKey:id(8),record:{id:id(7),revision:3},claimRevision:1});
 assert.equal(marker.target,await collectionPendingTarget(scope,id(7)));assert.equal(marker.expectedRevision,3);
 armCollectionPending(scope,marker);assert.throws(()=>armCollectionPending(scope,marker));assert.throws(()=>clearCollectionPending(scope,{...marker,requestKey:id(9)}));
 storage.map.set(scope,'{"format":"tampered"}');assert.throws(()=>readCollectionPending(scope));
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem(){throw Error('disabled');}}});assert.throws(()=>readCollectionPending(scope));
});

test('storage writes and deletes must be confirmed',async t=>{
 const storage=fakeStorage();useStorage(t,storage);const scope=await collectionPendingScope(ctx,claim),marker=await newCollectionPending(scope,{requestKey:id(8),record:null,claimRevision:1});
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{...storage,setItem(){}}});assert.throws(()=>armCollectionPending(scope,marker));
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:storage});armCollectionPending(scope,marker);
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{...storage,removeItem(){}}});assert.throws(()=>clearCollectionPending(scope,marker));
});
