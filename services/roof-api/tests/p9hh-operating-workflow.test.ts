import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {personalListFixture} from './helpers/personal-lists.js';
test('P9HH deletion is replayable without deleting the business record or reviving an earlier request',async()=>{
 const f=await personalListFixture();try{const id=randomUUID(),body={id,name:'Test list',query:f.job.number,kind:'jobs',branch:null};await f.call('POST','',body);
 for(let i=0;i<2;i++)assert.equal((await f.call('DELETE','/'+id,{revision:1})).statusCode,200);
 assert.equal((await f.call('GET','/'+id)).statusCode,404);assert.equal((await f.call('POST','',body)).statusCode,409);
 assert.equal((await f.call('POST','',{...body,id:randomUUID()})).statusCode,201);
 assert.equal((await f.app.inject({url:'/v1/operating-records/jobs/'+f.job.id,headers:{authorization:'writer'}})).statusCode,200);
 }finally{await f.close();}
});