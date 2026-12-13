import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {bindingFixture} from './helpers/binding-fixture.js';
import {branchA2Id,tenantBWriter} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

test('CRM and estimate takeoff selector traverse more than 2,000 records with branch and grant isolation',async()=>{
 const db=await setupDatabase();let app:any;
 try{
  const f=await bindingFixture(db);let principal=f.ctx;
  await withScope(db.owner,f.ctx,async c=>{
   await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code)
    SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,'Synthetic bulk lead '||g,source,'new'
    FROM roof_ops.lead CROSS JOIN generate_series(1,2100) g WHERE id=$1`,[f.lead.id]);
   await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code)
    SELECT tenant_id,entity_id,gen_random_uuid(),$2,customer_id,property_id,owner_id,'Other branch',source,'new'
    FROM roof_ops.lead WHERE id=$1`,[f.lead.id,branchA2Id]);
   await c.query(`INSERT INTO roof_ops.takeoff(tenant_id,entity_id,id,job_id,branch_id,customer_id,property_id,title,document_id,source_version_id,source_snapshot,input,state,result,result_sha256,failure,attempts,prepared_by,reviewed_by,review_notes,revision)
    SELECT tenant_id,entity_id,gen_random_uuid(),job_id,branch_id,customer_id,property_id,title,document_id,source_version_id,source_snapshot,input,state,result,result_sha256,failure,attempts,prepared_by,reviewed_by,review_notes,revision
    FROM roof_ops.takeoff CROSS JOIN generate_series(1,2100) WHERE id=$1`,[f.takeoff.id]);
  });
  app=createApp({pool:db.pool,authenticate:async auth=>{if(auth!=='Bearer scoped')throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;}});
  const get=(url:string)=>app.inject({url,headers:{authorization:'Bearer scoped'}});
  for(const base of ['/v1/crm/leads','/v1/estimates/'+f.estimate.id+'/takeoff-sources']){
   const records:any[]=[];let after:string|undefined,pages=0;
   do{const response=await get(base+'?limit=100'+(after?'&afterId='+after:''));assert.equal(response.statusCode,200,response.body);
    const page=response.json();assert.ok(page.records.length<=100);records.push(...page.records);pages++;after=page.nextCursor??undefined;
    if(after)assert.equal(after,page.records.at(-1).id);
   }while(after);
   assert.equal(records.length,2101);assert.equal(pages,22);assert.equal(new Set(records.map(r=>r.id)).size,2101);
   assert.deepEqual(records.map(r=>r.id),records.map(r=>r.id).slice().sort());
  }
  principal={...f.ctx,branchIds:[branchA2Id]};
  assert.equal((await get('/v1/crm/leads?limit=100')).json().records.length,1);
  assert.equal((await get('/v1/estimates/'+f.estimate.id+'/takeoff-sources?limit=100')).statusCode,404);
  principal={...f.ctx,grants:f.ctx.grants.filter((g:string)=>g!=='takeoffs:read')};
  assert.equal((await get('/v1/estimates/'+f.estimate.id+'/takeoff-sources?limit=100')).statusCode,403);
  principal={...tenantBWriter,grants:f.ctx.grants};
  assert.equal((await get('/v1/crm/leads?limit=100')).json().records.length,0);
  assert.equal((await get('/v1/estimates/'+f.estimate.id+'/takeoff-sources?limit=100')).statusCode,404);
 }finally{await app?.close();await db.close();}
});
