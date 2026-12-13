import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {personalListFixture} from './helpers/personal-lists.js';
test('P9HE private saved criteria replay once and only appear for their owner',async()=>{
 const f=await personalListFixture();try{
 const payload={id:randomUUID(),name:'My roofing jobs',query:'North',kind:'jobs',branch:f.job.branchId},r=await f.call('POST','',payload);
 assert.equal(r.statusCode,201,r.body);assert.equal((await f.call('POST','',payload)).statusCode,200);
 assert.equal((await f.call('GET','')).json().items.length,1);assert.equal((await f.call('GET','',undefined,'reader')).json().items.length,0);
 assert.equal((await f.call('POST','',{...payload,id:randomUUID(),branch:randomUUID()})).statusCode,403);
 }finally{await f.close();}
});