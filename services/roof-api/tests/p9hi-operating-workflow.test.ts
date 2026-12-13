import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {personalListFixture} from './helpers/personal-lists.js';
test('P9HI inaccessible saved criteria are redacted and never silently broadened',async()=>{
 const f=await personalListFixture();try{
 const id=randomUUID();await f.call('POST','',{id,name:'North team',kind:'jobs',query:'customer private reference',branch:f.job.branchId});
 await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[f.writer.subject]);
 const row=(await f.call('GET','/'+id)).json();assert.equal(row.needsReview,true);assert.deepEqual(row.criteria,{query:'',kind:null,branch:null});
 assert.equal((await f.call('POST','/'+id+'/results',{revision:1})).statusCode,403);
 assert.equal((await f.call('PATCH','/'+id,{name:'North team',revision:1,criteria:{kind:'properties',query:'Austin',branch:null}})).statusCode,200);
 assert.equal((await f.call('GET','/'+id)).json().needsReview,false);
 }finally{await f.close();}
});