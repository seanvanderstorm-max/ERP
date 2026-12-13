import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {sectionPrerequisites,sectionCases,caseValues} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('warm work projections recheck membership, prior evidence, new events and retirement against the current scoped snapshot',async()=>{
  const f=await serviceTicketFixture();
  try{
    const s=await sectionPrerequisites(f,'P7GM'),base='/'+s.section.id;
    let section=s.section;
    const save=async(phase:string,overrides:Record<string,string>={})=>{
      const action=sectionCases[phase]!,res=await s.api.post(base+'/observations/'+action.kind,{
        expectedRevision:section.revision,expectedSha256:section.latestSha256,values:{...caseValues(action.values,s.refs),...overrides}});
      assert.equal(res.statusCode,201,res.body);section=res.json().section;s.refs.set(phase,res.json().event.id);return res.json().event;
    };
    const get=(actor='reader')=>f.app.inject({url:'/v1/roof-programs/agreements/work?asOf=2025-08-08',headers:{authorization:actor}});
    const list=async(actor='reader')=>{const response=await get(actor);assert.equal(response.statusCode,200,response.body);return response.json().items;};
    const head=await save('P7GM');
    assert.equal((await list())[0].sourceSha256,head.sha256);assert.equal((await list())[0].sourceEventId,head.id);
    await f.db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[f.reader.subject,f.offsite.branchIds]);
    assert.deepEqual(await list(),[]);assert.deepEqual(await list('otherCompany'),[]);
    await f.db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[f.reader.subject,f.reader.branchIds]);
    assert.equal((await list())[0].sourceSha256,head.sha256);

    const sectionName=(await list())[0].sectionName;
    const rename=(name:string)=>withScope(f.db.owner,f.writer,c=>c.query('UPDATE roof_ops.roof_section SET name=$2 WHERE id=$1',[section.id,name]));
    await rename('Synthetic mismatched registration');assert.equal((await get()).statusCode,503);
    await rename(sectionName);assert.equal((await list())[0].sectionName,sectionName);

    // Exercise recovery from a bad synthetic historical row using the owner connection. Its stored head is unchanged.
    const draft=s.refs.get('P7DV')!;
    const original=await withScope(f.db.owner,f.writer,async c=>{
      const row=(await c.query('SELECT event FROM roof_ops.roof_section_event WHERE id=$1',[draft])).rows[0]!;
      const changed=await c.query("UPDATE roof_ops.roof_section_event SET event=jsonb_set(event,'{values,renewalTerms}',to_jsonb('Unreadable synthetic evidence'::text)) WHERE id=$1",[draft]);
      assert.equal(changed.rowCount,1);return row.event;
    });
    const broken=await get();assert.equal(broken.statusCode,503,broken.body);
    await withScope(f.db.owner,f.writer,c=>c.query('UPDATE roof_ops.roof_section_event SET event=$2::jsonb WHERE id=$1',[draft,JSON.stringify(original)]));
    assert.equal((await list())[0].sourceSha256,head.sha256);
    const delivery=await save('P7GN');assert.equal((await list())[0].sourceSha256,delivery.sha256);
    const support=await s.api.get(base+'/events/'+delivery.id+'?expectedSha256='+delivery.sha256,'reader');
    assert.equal(support.statusCode,200,support.body);assert.equal(support.json().event.id,delivery.id);
    const old=await s.api.get(base+'/events/'+delivery.id+'?expectedSha256='+head.sha256,'reader');assert.equal(old.statusCode,409,old.body);
    await save('P7GO');await save('P7DZ',{endedOn:'2025-08-05'});await save('P7EI',{retiredOn:'2025-12-31'});assert.deepEqual(await list(),[]);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await get()).statusCode,403);
  }finally{await f.close();}
});
