import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {personalListFixture} from './helpers/personal-lists.js';
test('P9HG concurrent changes preserve the first edit and expose the current version for comparison',async()=>{
 const f=await personalListFixture();try{const id=randomUUID();await f.call('POST','',{id,name:'Jobs',query:'North',kind:'jobs',branch:null});
 const rename=await f.call('PATCH','/'+id,{name:'North jobs',revision:1});assert.equal(rename.statusCode,200,rename.body);assert.equal(rename.json().revision,2);
 assert.equal((await f.call('PATCH','/'+id,{name:'Conflict',revision:1})).statusCode,409);
 const latest=(await f.call('GET','/'+id)).json();assert.equal(latest.name,'North jobs');
 const replace=await f.call('PATCH','/'+id,{revision:2,name:latest.name,criteria:{kind:'jobs',branch:f.job.branchId,query:'South'}});assert.equal(replace.json().criteria.query,'South');
 }finally{await f.close();}
});