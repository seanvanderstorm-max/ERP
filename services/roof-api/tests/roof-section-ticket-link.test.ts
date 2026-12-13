import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {serviceTicketFixture,openingValues} from './helpers/service-ticket-fixture.js';
import {addDispatchJob,dispatchTicket} from './helpers/service-dispatch-fixture.js';

test('only same-property and same-branch tickets across jobs are eligible to be recorded on the roof section',async()=>{
  const f=await serviceTicketFixture();
  try{
    const post=(path:string,payload:object,actor='writer',key:string=randomUUID())=>f.app.inject({method:'POST',url:path,payload,
      headers:{authorization:actor,'idempotency-key':key}});
    const makeJob=async(number:string,actor:'writer'|'offsite')=>{
      const response=await post('/v1/operating-records/jobs',{number,name:'Field '+number,branchId:f[actor].branchIds[0],
        customerId:f.job.customerId,propertyId:f.job.propertyId},actor);
      assert.equal(response.statusCode,201,response.body);return response.json().record;
    };
    const other=await makeJob('DM-SECOND','writer'),off=await makeJob('DM-OFF','offsite');
    const outside=await addDispatchJob(f,'DM-WRONG'),foreign=await addDispatchJob(f,'DM-FOREIGN','otherCompany');
    const a=await dispatchTicket(f,f.job),b=await dispatchTicket(f,other,{...openingValues,subject:'Old leak report'});
    const wrongSite=await dispatchTicket(f,outside),wrongBranch=await dispatchTicket(f,off,openingValues,'offsite');
    const wrongCompany=await dispatchTicket(f,foreign,openingValues,'otherCompany');
    const base='/v1/jobs/'+f.job.id+'/roof-sections';
    const response=await post(base,{jobRevision:1,values:{name:'North',location:'North building',roofSystem:'Built-up'}});
    assert.equal(response.statusCode,201,response.body);const section=response.json().section;
    const path=base+'/'+section.id,choice=path+'/ticket-choices',action=path+'/observations/service_link';
    const read=(query:string,actor='reader')=>f.app.inject({url:choice+query,headers:{authorization:actor}});
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'customers:read') WHERE id=$1",[f.reader.subject]);
    const first=await read('?limit=1');assert.equal(first.statusCode,200,first.body);
    const p=first.json();assert.equal(p.items.length,1);assert.equal(p.nextAfterId,p.items[0].id);
    const second=(await read('?limit=1&afterId='+p.nextAfterId)).json();
    assert.deepEqual([p.items[0].id,second.items[0].id],[a.id,b.id].sort());assert.equal(second.nextAfterId,null);
    for(const item of [...p.items,...second.items]){
      assert.deepEqual(Object.keys(item).sort(),['branchId','id','jobId','jobNumber','number','propertyId','subject'].sort());
      assert.equal(item.propertyId,f.property.id);
    }
    const cmd=(ticket:string,head=section)=>({expectedRevision:head.revision,expectedSha256:head.latestSha256,
      values:{ticket,relationship:'Repair',reason:'Leak repair affected this section'}});
    for(const id of [wrongSite.id,wrongBranch.id,wrongCompany.id,randomUUID()]){
      assert.equal((await post(action,cmd(id))).statusCode,400);
    }
    assert.equal((await post(action,cmd(b.id),'reader')).statusCode,403);
    const key=randomUUID(),saved=await post(action,cmd(b.id),'writer',key);
    assert.equal(saved.statusCode,201,saved.body);
    const record=saved.json();
    assert.equal(record.event.values.ticket,b.id);
    assert.equal(record.event.summary,other.number+' · Ticket #'+b.number+' · Old leak report');
    assert.equal((await post(action,cmd(b.id),'writer',key)).statusCode,200);
    assert.equal((await post(action,cmd(b.id,record.section))).statusCode,400);
    assert.deepEqual((await read('')).json().items.map((item:{id:string})=>item.id),[a.id]);
    assert.equal((await read('?limit=0')).statusCode,400);assert.equal((await read('?afterId=A')).statusCode,400);
    assert.equal((await read('','offsite')).statusCode,404);
  }finally{await f.close();}
});
