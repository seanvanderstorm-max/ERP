import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,branchAId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createRecord} from '../src/commands/receipt.js';
import {claimCommand} from '../src/claims/service.js';
import {collectionObservationCommand} from '../src/claim-collections/service.js';
import {prepareCollectionExportDraft} from '../src/claim-collections/export-draft.js';

async function waitForBlocked(owner:Pool,pid:number){
 const end=Date.now()+15000;
 while(Date.now()<end){
  if((await owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting)return;
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 throw Error('Expected the synthetic transaction to wait for a lock');
}

test('revoked membership or a disabled branch wins while draft export is waiting',async()=>{
 const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1}),blocker=await db.owner.connect();let locked=false;
 try{
  const grants=[...operatingGrants,'claim-collections:read','claim-collections:write','claim-collections:export'];
  const member=await provisionMembership(db.owner,{issuer:'https://collection-export-race.invalid',subject:'writer',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'test',reason:'Synthetic export authorization races'});
  const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants};
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'race-customer',payload:{displayName:'Synthetic customer'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'race-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'race-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'EXPORT-RACE',name:'Synthetic job'}})).result.record;
  const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:{carrier:'Synthetic',claimReference:'EX-RACE',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}},'race-claim')).result.record;
  await collectionObservationCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:claim.revision,data:{title:'Private synthetic report',category:'mortgage_endorsement',status:'waiting',partyRole:'mortgagee',partyName:'Synthetic lender',amountCents:'100',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'',notes:''}},'race-observation');
  assert.equal((await prepareCollectionExportDraft(worker,ctx)).records.length,1,'fixture includes a record that must not leak');
  const pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  await blocker.query('BEGIN');locked=true;
  await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  await blocker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:export') WHERE id=$1",[ctx.subject]);
  const revoked=prepareCollectionExportDraft(worker,ctx).then(()=>null,(error:any)=>error);
  await waitForBlocked(db.owner,pid);await blocker.query('COMMIT');locked=false;
  assert.equal((await revoked)?.code,'FORBIDDEN','a revoked export grant must not produce a projection');
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:export') WHERE id=$1",[ctx.subject]);
  await blocker.query('BEGIN');locked=true;
  await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  await blocker.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]);
  const disabled=prepareCollectionExportDraft(worker,ctx).then(()=>null,(error:any)=>error);
  await waitForBlocked(db.owner,pid);await blocker.query('COMMIT');locked=false;
  assert.equal((await disabled)?.code,'FORBIDDEN','a disabled branch must not produce a projection');
 }finally{
  if(locked)await blocker.query('ROLLBACK');blocker.release();
  await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));
  await worker.end();await db.close();
 }
});

test('an in-flight draft capture holds membership and branch locks until its transaction ends',async()=>{
 const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1}),blocker=await db.owner.connect();let locked=false;
 let resume:(()=>void)|undefined;
 try{
  const grants=[...operatingGrants,'claim-collections:read','claim-collections:write','claim-collections:export'];
  const member=await provisionMembership(db.owner,{issuer:'https://collection-export-race.invalid',subject:'capturing',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'test',reason:'Synthetic in-flight capture locks'});
  const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants};
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'capture-customer',payload:{displayName:'Synthetic customer'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'capture-property',payload:{customerId:customer.id,addressLine1:'2 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'capture-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'CAPTURE-RACE',name:'Synthetic job'}})).result.record;
  const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:{carrier:'Synthetic',claimReference:'CAPTURE',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}},'capture-claim')).result.record;
  await collectionObservationCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:claim.revision,data:{title:'Private synthetic report',category:'mortgage_endorsement',status:'waiting',partyRole:'mortgagee',partyName:'Synthetic lender',amountCents:'100',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'',notes:''}},'capture-observation');
  const pid=(await blocker.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  for(const kind of ['grant','branch'] as const){
   let reached!:()=>void;const waiting=new Promise<void>(r=>{reached=r;});
   const paused=new Promise<void>(r=>{resume=r;});let didPause=false;
   const wrapped={connect:async()=>{
    const client=await worker.connect(),query=client.query.bind(client),release=client.release.bind(client);
    (client as any).query=async(...args:any[])=>{
     if(!didPause&&typeof args[0]==='string'&&args[0].startsWith('SELECT 1 FROM roof_ops.claim_collection_observation WHERE')){didPause=true;reached();await paused;}
     return (query as any)(...args);
    };
    (client as any).release=(...args:any[])=>{(client as any).query=query;(client as any).release=release;return (release as any)(...args);};
    return client;
   }} as unknown as Pool;
   const capture=prepareCollectionExportDraft(wrapped,ctx);
   await Promise.race([waiting,capture.then(()=>{throw Error('Capture completed before the lock checkpoint');})]);
   await blocker.query('BEGIN');locked=true;
   await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
   const change=kind==='grant'
    ?blocker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:export') WHERE id=$1",[ctx.subject])
    :blocker.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]);
   await waitForBlocked(db.owner,pid);
   resume?.();resume=undefined;
   const result=await capture;assert.equal(result.records.length,1,'the authorized snapshot must retain its record');
   await change;await blocker.query('COMMIT');locked=false;
   await assert.rejects(prepareCollectionExportDraft(worker,ctx),{code:'FORBIDDEN'},'subsequent capture must see revoked authority');
   if(kind==='grant')await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:export') WHERE id=$1",[ctx.subject]);
   else await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));
  }
 }finally{
  resume?.();if(locked)await blocker.query('ROLLBACK');blocker.release();
  await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));
  await worker.end();await db.close();
 }
});
