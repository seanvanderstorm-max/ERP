import assert from 'node:assert/strict';
import type {warehouse} from './warehouse.js';
import {withScope} from '../../src/db/scope.js';
import {proposalHash} from '../../src/proposals/presentation.js';
import {cashFixture} from './cash-fixture.js';
import {openingValues} from './service-ticket-fixture.js';
import {registrationValues,sectionCases} from './roof-section-cases.js';
import {monthEnd} from '../../src/stock/operations/p8cq.js';
export async function agreementFundingFixture(f:Awaited<ReturnType<typeof warehouse>>){
  const previous=new Date();previous.setUTCDate(1);previous.setUTCMonth(previous.getUTCMonth()-1);
  const start=previous.toISOString().slice(0,10),end=monthEnd(start,0);
  const runtime=process.env.ROOF_AR_SHADOW_POSTING;
  let cash:Awaited<ReturnType<typeof cashFixture>>;
  try{
    process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
    cash=await cashFixture(f.db,[],start,'120000');
  }finally{if(runtime===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;else process.env.ROOF_AR_SHADOW_POSTING=runtime;}
  const branches=cash.writer.branchIds;
  for(const u of [f.admin,f.reviewer]){
    await withScope(f.db.owner,u,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[u.subject,branches]));Object.assign(u,{branchIds:branches});
  }
  const policy=await cash.preparePolicy();
  async function allocate(tag:string,amount:string){
    const receipt=(await cash.createCash('receipt',cash.receiptData(policy,tag+'-RECEIPT',amount),tag+'-receipt')).result.record;
    const approved=await cash.acceptCash(receipt.id);
    const application=(await cash.createCash('application',cash.applicationData(policy,{id:receipt.id,versionId:approved.result.versionId},tag+'-ALLOCATION',amount),tag+'-application')).result.record;
    await cash.acceptCash(application.id);
    const accepted=(await cash.getCash(application.id)).effectiveRecord;
    return {id:accepted.id,revision:accepted.revision,sha256:proposalHash(accepted),invoiceId:cash.invoice.id};
  }
  const funding=await allocate('AGREEMENT','120000');
  const base='/v1/jobs/'+cash.job.id,opened=await f.post(base+'/service-tickets',{jobRevision:cash.job.revision,values:{...openingValues,reportedOn:start,followUpOn:end}});
  assert.equal(opened.statusCode,201,opened.body);
  const ticket=opened.json().ticket;
  const created=await f.post(base+'/roof-sections',{jobRevision:cash.job.revision,values:registrationValues});assert.equal(created.statusCode,201,created.body);
  const section=created.json().section;let head=created.json().event;
  async function save(phase:string,overrides:Record<string,unknown>){
    const sample=sectionCases[phase]!,resp=await f.post(base+'/roof-sections/'+section.id+'/observations/'+sample.kind,{expectedRevision:head.revision,expectedSha256:head.sha256,values:{...sample.values,...overrides}});
    assert.equal(resp.statusCode,201,resp.body);head=resp.json().event;return head;
  }
  const draft=await save('P7DV',{startsOn:start,endsOn:monthEnd(start,11)});
  const signed=await save('P7DW',{agreement:draft.id,authorizedOn:start});
  const link=await save('P7DM',{ticket:ticket.id});
  const visit=await save('P7EA',{version:signed.id,dueOn:end});
  const completion=await save('P7EC',{visit:visit.id,service:link.id,completedOn:end,result:'Completed as scoped',remaining:''});
  const pin=(e:typeof head)=>({sectionId:section.id,eventId:e.id,revision:e.revision,sha256:e.sha256});
  async function renewal(){
    const next=monthEnd(start,12).slice(0,7)+'-01';
    const event=await save('P7DY',{agreement:draft.id,startsOn:next,endsOn:monthEnd(next,11),authorizedOn:start});
    return {agreement:pin(event),funding:await allocate('RENEWAL','1000')};
  }
  return {cash,funding,agreement:pin(signed),delivery:pin(completion),job:cash.job,ticket,section,end,start,renewal};
}

// Copy three genuine source editions per roof for a deterministic cursor boundary.
export async function manyAgreementSources(f:Awaited<ReturnType<typeof warehouse>>,sectionId:string){
  const uuid=(prefix:string,n:number)=>prefix+'-0000-4000-8000-'+String(n).padStart(12,'0');
  await withScope(f.db.owner,f.admin,async c=>{
    const section=(await c.query('SELECT * FROM roof_ops.roof_section WHERE id=$1',[sectionId])).rows[0];
    const samples=(await c.query('SELECT event FROM roof_ops.roof_section_event WHERE section_id=$1 AND revision<=3 ORDER BY revision',[sectionId])).rows.map(r=>r.event);
    assert.equal(samples[2].kind,'agreement_start');
    const roofs=[],events=[];
    for(let n=1;n<=2002;n++){
      const id=uuid('fffb0000',n),name='Agreement pagination roof '+n;
      roofs.push({id,name,number:section.number+n});
      let previous:string|null=null;
      const ids=[uuid('fffc0000',n),uuid('fffd0000',n),uuid('fffe0000',n)];
      for(const [index,sample] of samples.entries()){
        const values={...sample.values};
        if(index===0)values.name=name;
        if(index===2)values.agreement=ids[1];
        const event={...sample,id:ids[index],sectionId:id,previousSha256:previous,values};
        const sha256=proposalHash(event);events.push({event,sha256});previous=sha256;
      }
    }
    const scope=[section.tenant_id,section.entity_id,section.branch_id,section.customer_id,section.property_id,section.origin_job_id];
    await c.query(`INSERT INTO roof_ops.roof_section(tenant_id,entity_id,branch_id,customer_id,property_id,origin_job_id,id,number,name)
      SELECT $1,$2,$3,$4,$5,$6,(j->>'id')::uuid,(j->>'number')::int,j->>'name' FROM jsonb_array_elements($7::jsonb) j`,[...scope,JSON.stringify(roofs)]);
    await c.query(`INSERT INTO roof_ops.roof_section_event(tenant_id,entity_id,branch_id,customer_id,property_id,job_id,section_id,id,revision,previous_revision,previous_sha256,actor,kind,event,sha256,request_key,request_sha256)
      SELECT $1,$2,$3,$4,$5,$6,(e->>'sectionId')::uuid,(e->>'id')::uuid,(e->>'revision')::int,nullif((e->>'revision')::int-1,0),e->>'previousSha256',(e->>'actor')::uuid,e->>'kind',e,j->>'sha256',e->>'id',j->>'sha256'
      FROM jsonb_array_elements($7::jsonb) j CROSS JOIN LATERAL (SELECT j->'event' AS e) event_body`,[...scope,JSON.stringify(events)]);
  });
  return [uuid('fffe0000',2000),uuid('fffe0000',2001),uuid('fffe0000',2002)];
}
