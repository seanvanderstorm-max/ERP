import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {sectionPrerequisites} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('warranty queue verifies an earlier registration and current branch access even when the head has already been read',async()=>{
  const f=await serviceTicketFixture();
  try{
    const seed=await sectionPrerequisites(f,'P7FT');
    const get=()=>f.app.inject({url:'/v1/roof-programs/warranty/work?kind=registration_due',headers:{authorization:'reader'}});
    const first=await get();assert.equal(first.statusCode,200,first.body);
    assert.equal(first.json().items[0].sourceSha256,seed.section.latestSha256);
    const reference=seed.refs.get('P7FS')!;
    const original=await withScope(f.db.owner,f.writer,async c=>{
      const row=await c.query('SELECT event FROM roof_ops.roof_section_event WHERE section_id=$1 AND revision=1',[seed.section.id]);
      const original=row.rows[0]!.event;
      assert.notEqual(original.id,reference);
      const changed=await c.query("UPDATE roof_ops.roof_section_event SET event=jsonb_set(event,'{values,name}',to_jsonb('Different synthetic registration'::text)) WHERE id=$1",[original.id]);
      assert.equal(changed.rowCount,1);return original;
    });
    const invalid=await get();assert.equal(invalid.statusCode,503,invalid.body);
    await withScope(f.db.owner,f.writer,c=>c.query('UPDATE roof_ops.roof_section_event SET event=$2::jsonb WHERE id=$1',[original.id,JSON.stringify(original)]));
    const current=await get();assert.equal(current.statusCode,200,current.body);assert.equal(current.json().items[0].sourceEventId,reference);
    await f.db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[f.reader.subject,f.offsite.branchIds]);
    const moved=await get();assert.equal(moved.statusCode,200,moved.body);assert.deepEqual(moved.json().items,[]);
  }finally{await f.close();}
});
