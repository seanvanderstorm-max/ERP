import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/http/app.js';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {createRecord} from '../src/commands/receipt.js';
import {provisionMembership} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';
import {ApiError} from '../src/domain/errors.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {crmCommand,crmRead} from '../src/crm/service.js';

test('CRM capture, duplicate review, stage rules, revisions, history and scoped denials',async()=>{
 const db=await setupDatabase();
 const grants=['leads:read','leads:create','leads:update','leads:configure','leads:export'];
 const ctx={...tenantAWriter,grants:[...tenantAWriter.grants,...grants]};
 let principal=ctx;
 const app=createApp({pool:db.pool,authenticate:async h=>{if(h!=='Bearer crm')throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;}});
 const base='/v1/crm/leads',auth={authorization:'Bearer crm'};
 const send=(method:'GET'|'POST'|'PATCH',url:string,payload?:unknown,revision?:number,key:string=randomUUID())=>app.inject({method,url,headers:{...auth,'idempotency-key':key,...(revision?{'if-match':`"${revision}"`}:{})},...(payload?{payload}:{})});
 try{
  assert.equal((await app.inject({method:'GET',url:base})).statusCode,401);
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'crm-c',payload:{displayName:'Synthetic CRM customer'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'crm-p',payload:{customerId:customer.id,addressLine1:'10 Synthetic St',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const owner=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'CRM owner',tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:[branchAId],grants:['leads:read'],operator:'test',reason:'Synthetic CRM test'});
  const input={title:'Storm roof inquiry',source:'Referral',branchId:branchAId,customerId:customer.id,propertyId:property.id,ownerId:owner.id,stageCode:'new',qualificationNote:'',lossReason:'',nextAction:'Call homeowner',dueDate:'2026-10-20'};
  assert.equal((await send('GET','/v1/crm/stages')).statusCode,200);
  assert.equal((await send('GET','/v1/crm/owners')).json().records.length,1);
  const first=await send('POST',base,input,undefined,'first');assert.equal(first.statusCode,201,first.body);const lead=first.json().record;
  assert.deepEqual((await send('POST',base,input,undefined,'first')).json(),first.json());
  assert.equal((await send('POST',base,{...input,title:'changed'},undefined,'first')).statusCode,409);
  assert.equal((await send('POST',base,input)).json().error,'DUPLICATE_REVIEW_REQUIRED');
  assert.equal((await send('GET',base+'/duplicates?customerId='+customer.id+'&propertyId='+property.id+'&branchId='+branchAId)).json().records[0].id,lead.id);
  assert.equal((await send('POST',base,{...input,duplicateOfId:randomUUID()})).statusCode,409);
  const second=await send('POST',base,{...input,title:'Reviewed duplicate',duplicateOfId:lead.id});assert.equal(second.statusCode,201,second.body);
  assert.equal((await send('PATCH',base+'/'+lead.id,{stageCode:'qualified'},1)).statusCode,422);
  assert.equal((await send('PATCH',base+'/'+lead.id,{dueDate:'2026-02-30'},1)).statusCode,400);
  assert.equal((await send('PATCH',base+'/'+lead.id,{stageCode:'lost',lossReason:'No budget'},1)).statusCode,422);
  const update={stageCode:'qualified',qualificationNote:'Scope and interest confirmed'};
  const updated=await send('PATCH',base+'/'+lead.id,update,1,'qualify');assert.equal(updated.statusCode,200,updated.body);assert.equal(updated.json().record.revision,2);
  assert.deepEqual((await send('PATCH',base+'/'+lead.id,update,1,'qualify')).json(),updated.json());
  assert.equal((await send('PATCH',base+'/'+lead.id,{title:'Stale'},1)).statusCode,409);
  const note=await send('POST',base+'/'+lead.id+'/activities',{note:'Customer asked for an inspection'},2,'note');assert.equal(note.statusCode,201,note.body);
  assert.equal((await send('POST',base+'/'+lead.id+'/activities',{note:'Customer asked for an inspection'},2,'note')).json().record.revision,3);
  const closed=await send('PATCH',base+'/'+lead.id,{stageCode:'lost',lossReason:'Timing',nextAction:'',dueDate:null},3);assert.equal(closed.statusCode,200,closed.body);
  assert.equal((await send('PATCH',base+'/'+lead.id,{stageCode:'new',lossReason:''},4)).statusCode,422);
  assert.equal((await send('PATCH',base+'/'+lead.id,{stageCode:'new',lossReason:'',reopen:true},4)).statusCode,200);
  const history=(await send('GET',base+'/'+lead.id+'/activities')).json().records;
  assert.equal(history.length,5);assert.equal(history[1].beforeSnapshot.revision,1);assert.equal(history[1].afterSnapshot.stageCode,'qualified');
  await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.lead_activity')),/permission denied/);
  assert.equal((await send('PATCH','/v1/crm/stages/new',{label:'Inquiry',position:10,enabled:true},1)).statusCode,200);
  assert.equal((await send('PATCH','/v1/crm/stages/new',{label:'Stale',position:10,enabled:true},1)).statusCode,409);
  principal={...ctx,branchIds:[branchA2Id]};
  assert.equal((await send('GET',base+'/'+lead.id)).statusCode,404);
  assert.equal((await send('GET',base)).json().records.length,0);
  assert.equal((await send('GET','/v1/crm/owners')).json().records.length,0);
  assert.equal((await send('POST',base,{...input,branchId:branchA2Id})).statusCode,422);
  assert.equal((await send('POST',base,input,undefined,'first')).statusCode,404);
  principal={...tenantBWriter,grants};assert.equal((await send('GET',base+'/'+lead.id)).statusCode,404);
  principal={...ctx,grants:['leads:read']};assert.equal((await send('POST',base,input)).statusCode,403);
  principal={...ctx,grants:[]};assert.equal((await send('GET',base)).statusCode,403);
 }finally{await app.close();await db.close();}
});

test('CRM parallel retries and edits serialize; failed history rolls back the lead and receipt',async()=>{
 const db=await setupDatabase(),pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
 const ctx={...tenantAWriter,grants:[...tenantAWriter.grants,'leads:read','leads:create','leads:update']};
 try{
  const c=(await createRecord(pool,ctx,{kind:'customers',key:'parallel-c',payload:{displayName:'Concurrent synthetic customer'}})).result.record;
  const p=(await createRecord(pool,ctx,{kind:'properties',key:'parallel-p',payload:{customerId:c.id,addressLine1:'20 Synthetic Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const o=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'Parallel owner',tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:[branchAId],grants:['leads:read'],operator:'test',reason:'Concurrent synthetic test'});
  const input={title:'Concurrent inquiry',source:'Referral',customerId:c.id,propertyId:p.id,ownerId:o.id,branchId:branchAId};
  const result=await Promise.all([crmCommand(pool,ctx,'create',input,'parallel'),crmCommand(pool,ctx,'create',input,'parallel')]);
  assert.equal(result.filter(r=>r.replayed).length,1);assert.deepEqual(result[0].result,result[1].result);
  const id=result[0].result.record.id;
  const changes=await Promise.allSettled([crmCommand(pool,ctx,'update',{title:'Editor A'},'editor-a',id,1),crmCommand(pool,ctx,'update',{title:'Editor B'},'editor-b',id,1)]);
  assert.equal(changes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((changes.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');
  assert.equal((await crmRead(pool,ctx,'activities',{id}) as any).records.length,2);
  // A database failure at immutable-history insertion must roll back both preceding update and receipt.
  await db.owner.query("CREATE FUNCTION roof_ops.test_crm_history_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic history failure'; END$$");
  await db.owner.query('CREATE TRIGGER test_crm_failure BEFORE INSERT ON roof_ops.lead_activity FOR EACH ROW EXECUTE FUNCTION roof_ops.test_crm_history_failure()');
  try{await assert.rejects(crmCommand(pool,ctx,'note',{note:'Atomic note'},'rollback-note',id,2),e=>(e as ApiError).status===503);}
  finally{await db.owner.query('DROP TRIGGER test_crm_failure ON roof_ops.lead_activity');await db.owner.query('DROP FUNCTION roof_ops.test_crm_history_failure()');}
  assert.equal((await crmRead(pool,ctx,'lead',{id}) as any).revision,2);
  assert.equal((await crmCommand(pool,ctx,'note',{note:'Atomic note'},'rollback-note',id,2)).replayed,false);
  assert.equal((await crmRead(pool,ctx,'activities',{id,limit:2}) as any).nextRevision,2);
  assert.equal((await crmRead(pool,ctx,'activities',{id,afterRevision:2}) as any).records.length,1);
  // Different keys for a new tuple cannot race past duplicate review.
  const p2=(await createRecord(pool,ctx,{kind:'properties',key:'parallel-p2',payload:{customerId:c.id,addressLine1:'21 Synthetic Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const captures=await Promise.allSettled([crmCommand(pool,ctx,'create',{...input,propertyId:p2.id},'capture-a'),crmCommand(pool,ctx,'create',{...input,propertyId:p2.id},'capture-b')]);
  assert.equal(captures.filter(r=>r.status==='fulfilled').length,1);assert.equal((captures.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code,'DUPLICATE_REVIEW_REQUIRED');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM roof_ops.lead')).rows[0].n,0);
 }finally{await pool.end();await db.close();}
});
