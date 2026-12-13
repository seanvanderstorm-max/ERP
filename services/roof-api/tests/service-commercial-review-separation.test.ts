import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {billingCases,billingFixture,billingSetup} from './helpers/service-billing-cases.js';

for(const [phase,evidence] of [['P7FF','P7EN'],['P7FI','P7FH'],['P7FP','P7FO']] as const){
  if(!billingCases[phase])continue;
  test(phase+' requires a second person even when the preparer has all review and write permissions',async()=>{
    const fixture=await billingFixture();
    const {f,actors}=fixture,writer=actors.writer!,reviewer=actors.reviewer!;
    const dual={...writer,grants:[...new Set([...writer.grants,...reviewer.grants])]};
    const dualApp=createApp({pool:f.db.pool,authenticate:async()=>dual});
    try{
      const before=await f.effects(),s=await billingSetup(fixture,phase);
      assert.equal(s.events.get(evidence)!.actor,writer.subject);
      assert.notEqual(writer.subject,reviewer.subject);
      await f.db.owner.query('UPDATE roof_ops.identity_member SET grants=$1 WHERE id=$2',[dual.grants,dual.subject]);
      const request=await s.command(s.values);
      const denied=await dualApp.inject({method:'POST',url:s.base+'/observations/'+s.scenario.kind,
        headers:{'idempotency-key':randomUUID()},payload:request});
      assert.equal(denied.statusCode,400,denied.body);
      assert.match(denied.body,/different|another|independent|same person/i);
      const accepted=await s.post(s.scenario.kind,request,'reviewer');
      assert.equal(accepted.statusCode,201,accepted.body);assert.equal(accepted.json().event.actor,reviewer.subject);
      assert.deepEqual(await f.effects(),before);
    }finally{await dualApp.close();await fixture.close();}
  });
}
