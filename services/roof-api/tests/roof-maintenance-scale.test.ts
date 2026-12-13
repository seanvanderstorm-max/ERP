import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {sectionCases,caseValues,registrationValues,sectionPrerequisites} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {addDispatchJob} from './helpers/service-dispatch-fixture.js';

type Obligation = {id?:string;obligationId:string;sourceEventId:string;sectionId:string;branchId:string;dueOn:string;kind:string};
type Queue = {items:Obligation[];nextCursor:string|null};

test('maintenance review returns all 2,002 eligible obligations and filters the oldest accepted entry on page 21',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),path='/v1/roof-maintenance-obligations',asOf='2025-08-02';
    const expected=new Set<string>();
    async function read(params:Record<string,string>):Promise<Queue>{
      const query=new URLSearchParams({asOf,limit:'100',...params});
      const response=await f.app.inject({url:path+'?'+query,headers:{authorization:'reader'}});
      assert.equal(response.statusCode,200,response.body);
      const data=response.json();assert.equal(data.asOf,asOf);return data;
    }
    const target=await sectionPrerequisites(f,'P7EA','First enrolled section');
    const visit=await target.api.post('/'+target.section.id+'/observations/visit_due',{
      expectedRevision:target.section.revision,expectedSha256:target.section.latestSha256,
      values:{...target.values,dueOn:asOf,scope:'Distinct first authorized visit'}
    });
    assert.equal(visit.statusCode,201,visit.body);
    const first=visit.json().event;expected.add(first.id);

    // Use real application writes across independent sections. This matches normal
    // section histories and exercises application validation, hashes and RLS for every row.
    let written=0;
    for(let group=1;written<2001;group++){
      const seed=await sectionPrerequisites(f,'P7EG','Roof '+group);
      let section=seed.section;
      for(let i=0;i<36&&written<2001;i++){
        const response=await seed.api.post('/'+section.id+'/observations/drainage_service',{
          expectedRevision:section.revision,expectedSha256:section.latestSha256,
          values:{...seed.values,location:'Roof '+group+' drain '+(i+1),dueOn:'2025-08-01'}
        });
        assert.equal(response.statusCode,201,response.body);
        const saved=response.json();section=saved.section;expected.add(saved.event.id);written++;
      }
    }
    assert.equal(expected.size,2002);
    // Give another branch an eligible obligation with the exact same type/date as
    // the sought row. Filtering by type or reporting date must still return one ticket.
    const privateJob=await addDispatchJob(f,'PRIVATE-MAINT','offsite');
    const privatePath='/v1/jobs/'+privateJob.id+'/roof-sections';
    const add=(suffix:string,payload:object)=>f.app.inject({method:'POST',url:privatePath+suffix,
      headers:{authorization:'offsite','idempotency-key':randomUUID()},payload});
    const created=await add('',{jobRevision:privateJob.revision,values:{...registrationValues,name:'Private test site'}});
    assert.equal(created.statusCode,201,created.body);
    let privateSection=created.json().section;
    const refs=new Map<string,string>();
    for(const key of ['P7DV','P7DW','P7EA']){
      const sample=sectionCases[key]!;
      const values=caseValues(sample.values,refs);
      if(key==='P7EA')values.dueOn=asOf;
      const saved=await add('/'+privateSection.id+'/observations/'+sample.kind,{
        expectedRevision:privateSection.revision,expectedSha256:privateSection.latestSha256,values
      });
      assert.equal(saved.statusCode,201,saved.body);
      privateSection=saved.json().section;refs.set(key,saved.json().event.id);
    }
    let cursor:string|null=null,pages=0,lastId='';
    const seen=new Set<string>();
    do {
      const page=await read(cursor?{cursor}:{});
      for(const row of page.items){
        assert.equal(row.branchId,f.job.branchId);
        assert.ok(expected.has(row.obligationId)&&!seen.has(row.obligationId),'Missing, repeated or unauthorized maintenance obligation');
        seen.add(row.obligationId);lastId=row.obligationId;
      }
      cursor=page.nextCursor;pages++;assert.ok(pages<=21,'Maintenance cursor failed to advance');
    }while(cursor);
    assert.equal(pages,21);assert.equal(seen.size,2002);assert.equal(lastId,first.id);
    for(const query of [{due:'today'},{kind:'visit'},{due:'today',kind:'visit'}] as Record<string,string>[]){
      const result=await read({...query,limit:'1'});assert.equal(result.nextCursor,null);
      assert.deepEqual(result.items.map(r=>[r.obligationId,r.sourceEventId,r.sectionId,r.dueOn,r.kind]),[[first.id,first.id,target.section.id,asOf,'visit']]);
    }
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
