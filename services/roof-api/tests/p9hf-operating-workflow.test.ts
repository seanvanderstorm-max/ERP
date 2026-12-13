import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {personalListFixture} from './helpers/personal-lists.js';
test('P9HF restored list requires its owner, edition and an authorized branch',async()=>{
 const f=await personalListFixture();try{
 const id=randomUUID(),r=await f.call('POST','',{id,name:'Service jobs',kind:'jobs',query:f.job.number,branch:f.job.branchId});assert.equal(r.statusCode,201,r.body);
 const restore=(rev:number,actor='writer')=>f.call('POST','/'+id+'/results',{revision:rev},actor);
 const output=await restore(1);assert.deepEqual(output.json().items.map((x:{id:string})=>x.id),[f.job.id]);assert.equal((await restore(2)).statusCode,409);
 assert.equal((await restore(1,'reader')).statusCode,404);
 }finally{await f.close();}
});