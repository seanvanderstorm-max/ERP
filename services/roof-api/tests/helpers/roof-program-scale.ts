import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withScope} from '../../src/db/scope.js';
import {proposalHash} from '../../src/proposals/presentation.js';
import {sectionForms,type SectionEvent,type Values} from '../../src/roof-sections/forms.js';
import {sectionCases,sectionPrerequisites} from './roof-section-cases.js';
import {serviceTicketFixture} from './service-ticket-fixture.js';

export async function verifyProgramScale(program:'warranty'|'agreements',phase:string,kind:string,asOf:string,priorDate:string){
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),seed=await sectionPrerequisites(f,phase,'Sentinel roof section'),s=seed.section;
    const posted=await seed.api.post('/'+s.id+'/observations/'+sectionCases[phase]!.kind,{
      expectedRevision:s.revision,expectedSha256:s.latestSha256,values:seed.values});
    assert.equal(posted.statusCode,201,posted.body);
    const sentinel=posted.json().event;
    const expected=new Set<string>([sentinel.id]);
    // Clone one API-validated chain into 2,001 section identities. Rebind every reference and rebuild both hashes.
    await withScope(f.db.pool,f.writer,async c=>{
      const raw=await c.query('SELECT event FROM roof_ops.roof_section_event WHERE section_id=$1 ORDER BY revision',[s.id]);
      const example=raw.rows.map(row=>row.event as Omit<SectionEvent,'sha256'>);
      const sections:{id:string;num:number;name:string}[]=[];
      const batches=example.map(()=>[] as {event:Omit<SectionEvent,'sha256'>;sha256:string;request_sha:string}[]);
      for(let n=0;n<2001;n++){
        const id=randomUUID(),name='Program scale roof '+n;
        sections.push({id,num:n+2,name});
        const mapped=new Map<string,string>(),history:SectionEvent[]=[];
        for(const [i,template] of example.entries()){
          const eventId=randomUUID(),values:Values={};
          for(const [key,value] of Object.entries(template.values))values[key]=typeof value==='string'?(mapped.get(value)??value):value;
          if(template.kind==='register')values.name=name;
          if(template.id===sentinel.id){values.dueOn=priorDate;expected.add(eventId);}
          const definition=sectionForms.find(form=>form.kind===template.kind)!;
          const previous=history.at(-1),summary=definition.summarize?.(values,history);
          const {summary:_summary,...body}=template;
          const event={...body,id:eventId,sectionId:id,values,previousSha256:previous?.sha256??null,...(summary?{summary}:{})};
          const sha256=proposalHash(event);
          const command=previous?{expectedRevision:previous.revision,expectedSha256:previous.sha256}:{jobRevision:f.job.revision};
          const request=proposalHash({jobId:f.job.id,sectionId:i===0?null:id,kind:event.kind,...command,values});
          batches[i]!.push({event,sha256,request_sha:request});mapped.set(template.id,eventId);history.push({...event,sha256});
        }
      }
      const scope=[f.writer.tenantId,f.writer.entityId,f.writer.branchIds[0],f.customer.id,f.property.id,f.job.id];
      await c.query(`INSERT INTO roof_ops.roof_section(tenant_id,entity_id,branch_id,customer_id,property_id,origin_job_id,id,number,name)
        SELECT $1,$2,$3,$4,$5,$6,q.id,q.num,q.name FROM jsonb_to_recordset($7) q(id uuid,num integer,name text)`,[...scope,JSON.stringify(sections)]);
      for(const batch of batches){
        await c.query(`INSERT INTO roof_ops.roof_section_event(tenant_id,entity_id,branch_id,customer_id,property_id,job_id,section_id,id,
          revision,previous_revision,previous_sha256,actor,kind,event,sha256,request_key,request_sha256)
          SELECT $1,$2,$3,$4,$5,$6,(q.event->>'sectionId')::uuid,(q.event->>'id')::uuid,(q.event->>'revision')::integer,
          nullif((q.event->>'revision')::integer-1,0),q.event->>'previousSha256',(q.event->>'actor')::uuid,q.event->>'kind',q.event,
          q.sha256,q.event->>'id',q.request_sha FROM jsonb_to_recordset($7) q(event jsonb,sha256 text,request_sha text)`,[...scope,JSON.stringify(batch)]);
      }
    });
    assert.equal(expected.size,2002);
    // The bulk fixture bypasses normal incremental load. Refresh its planner statistics before timing pagination.
    await f.db.owner.query('ANALYZE roof_ops.roof_section, roof_ops.roof_section_event');
    const base='/v1/roof-programs/'+program+'/work';
    const get=(query:Record<string,string>,actor='reader')=>f.app.inject({url:base+'?'+new URLSearchParams({asOf,kind,limit:'100',...query}),headers:{authorization:actor}});
    type Row={id:string;sourceEventId:string;sourceSha256:string;viewJobId:string;sectionId:string;kind:string;dueOn:string};
    async function page(query:Record<string,string>,actor='reader'){
      const response=await get(query,actor);assert.equal(response.statusCode,200,response.body);
      return response.json() as {items:Row[];nextCursor:string|null;program:string;asOf:string};
    }
    let cursor:string|null=null,pages=0,last:Row|undefined;
    const timings:number[]=[];
    const seen=new Set<string>();
    do{
      const start=performance.now(),result=await page(cursor?{cursor}:{});
      timings.push(performance.now()-start);
      assert.equal(result.program,program);assert.equal(result.asOf,asOf);assert.ok(result.items.length);
      for(const row of result.items){
        assert.equal(row.kind,kind);assert.equal(row.viewJobId,f.job.id);assert.ok(expected.has(row.sourceEventId));
        assert.ok(!seen.has(row.sourceEventId));seen.add(row.sourceEventId);last=row;
      }
      if(pages===0&&result.nextCursor){
        const changed=await get({cursor:result.nextCursor,due:'today'});
        assert.equal(changed.statusCode,400,changed.body);
      }
      cursor=result.nextCursor;assert.ok(++pages<=21);
    }while(cursor);
    assert.equal(pages,21);assert.equal(seen.size,expected.size);
    assert.equal(last!.sourceEventId,sentinel.id);assert.equal(last!.sourceSha256,sentinel.sha256);
    const current=await page({due:'today'});assert.deepEqual(current.items.map(row=>row.sourceEventId),[sentinel.id]);
    for(const who of ['offsite','otherCompany'])assert.deepEqual((await page({},who)).items,[]);
    const detail=await seed.api.get('/'+s.id+'/events/'+sentinel.id+'?expectedSha256='+sentinel.sha256,'reader');
    assert.equal(detail.statusCode,200,detail.body);assert.deepEqual(detail.json().event,sentinel);
    assert.deepEqual(await f.effects(),before);
    timings.sort((a,b)=>a-b);
    console.log(program+' 2,002 items / 21 pages: median '+Math.round(timings[10]!)+' ms, slowest '+Math.round(timings[20]!)+' ms');
  }finally{await f.close();}
}
