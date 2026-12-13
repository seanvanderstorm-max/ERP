import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {proposalHash} from '../../src/proposals/presentation.js';
import {caseValues,registrationValues,sectionCases,sectionTestApi,type SectionCase} from './roof-section-cases.js';
import {serviceTicketFixture} from './service-ticket-fixture.js';

type Overrides = SectionCase['values'];
type Entry = {id:string;kind:string;revision:number;previousSha256:string|null;sha256:string;values:Record<string,string|number>};
type Fixture = Awaited<ReturnType<typeof serviceTicketFixture>>;
export const reference = (key:string)=>({$ref:key});

async function start(f:Fixture){
  const api=sectionTestApi(f);
  const created=await api.post('',{jobRevision:f.job.revision,values:registrationValues});
  assert.equal(created.statusCode,201,created.body);
  const {section,event}=created.json();
  let head:Entry=event;
  const accepted:Entry[]=[head],refs=new Map<string,string>([['P7DI',head.id]]);
  const path='/'+section.id;

  // Each journey drives the same commands that the protected workspace submits.
  async function write(phase:string,overrides:Overrides={},alias=phase,expected?:{status:number;message:RegExp}){
    const sample=sectionCases[phase];
    assert.ok(sample,'A released feature and its fixture must exist for '+phase);
    const fields={...sample.values,...overrides};
    if(!refs.has('ticket')&&Object.values(fields).some(v=>typeof v==='object'&&v.$ref==='ticket')){
      refs.set('ticket',(await f.open()).id);
    }
    const values=caseValues(fields,refs);
    const response=await api.post(path+'/observations/'+sample.kind,{expectedRevision:head.revision,expectedSha256:head.sha256,values});
    if(expected){
      assert.equal(response.statusCode,expected.status,response.body);
      assert.match(response.body,expected.message);
      const current=await api.get(path,'reader');
      assert.equal(current.statusCode,200,current.body);
      assert.equal(current.json().section.latestSha256,head.sha256,'A rejected action changed section history');
      return;
    }
    assert.equal(response.statusCode,201,response.body);
    const saved=response.json().event as Entry;
    assert.deepEqual(saved.values,values);
    assert.equal(saved.kind,sample.kind);
    assert.equal(saved.revision,head.revision+1);
    assert.equal(saved.previousSha256,head.sha256);
    const {sha256,...snapshot}=saved;
    assert.equal(proposalHash(snapshot),sha256);
    assert.equal(response.json().section.latestSha256,sha256);
    accepted.push(saved);head=saved;refs.set(alias,saved.id);
  }
  async function seed(...phases:string[]){
    for(const key of phases){
      if(refs.has(key))continue;
      assert.ok(sectionCases[key],'Unknown prerequisite '+key);
      await seed(...sectionCases[key]!.requires??[]);
      await write(key);
    }
  }
  async function checkHistory(){
    const entries:Entry[]=[];let cursor:number|null=null;
    do {
      const page=await api.get(path+'/history?limit=3'+(cursor?'&beforeRevision='+cursor:''),'reader');
      assert.equal(page.statusCode,200,page.body);
      const result=page.json();entries.push(...result.items);
      assert.ok(entries.length<=accepted.length,'History repeated a page or included a rejected action');
      cursor=result.nextBeforeRevision;
    }while(cursor!==null);
    assert.deepEqual(entries,[...accepted].reverse(),'The complete immutable history must match the accepted commands');
  }
  async function sharedJobHistory(){
    const newJob=await f.app.inject({method:'POST',url:'/v1/operating-records/jobs',headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{branchId:f.job.branchId,customerId:f.customer.id,propertyId:f.property.id,number:'AFTERCARE-2',name:'Later work at the same site'}});
    assert.equal(newJob.statusCode,201,newJob.body);
    const detail=await f.app.inject({url:'/v1/jobs/'+newJob.json().record.id+'/roof-sections'+path,headers:{authorization:'reader'}});
    assert.equal(detail.statusCode,200,detail.body);assert.equal(detail.json().section.id,section.id);
    assert.equal(detail.json().section.latestSha256,head.sha256);assert.deepEqual(detail.json().forms,[]);
  }
  return {
    seed,save:(phase:string,values:Overrides={},alias=phase)=>write(phase,values,alias),
    reject:(phase:string,values:Overrides,reason:RegExp,status=400)=>write(phase,values,phase,{status,message:reason}),
    checkHistory,sharedJobHistory
  };
}

export async function roofSectionJourney(run:(j:Awaited<ReturnType<typeof start>>)=>Promise<void>){
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),j=await start(f);
    await run(j);await j.checkHistory();
    assert.deepEqual(await f.effects(),before,'Section activity unexpectedly changed financial records');
  }finally{await f.close();}
}
