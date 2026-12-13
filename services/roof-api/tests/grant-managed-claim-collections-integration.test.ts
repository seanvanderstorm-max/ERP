import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {bootstrapCompany,dexSubject} from '../scripts/bootstrap-company.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {grantManagedClaimCollections} from '../scripts/grant-managed-claim-collections.js';
import type {Pool} from 'pg';

test('explicit owner and selected Dex member grants are atomic, audited and do not elevate another member',async()=>{
 const db=await setupDatabase(),keys=['DEX_OWNER_EMAIL','DEX_USER2_EMAIL','DEX_USER2_USERID','DEX_USER3_EMAIL','DEX_USER3_USERID'] as const;
 const prior=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  Object.assign(process.env,{DEX_OWNER_EMAIL:'owner@example.test',DEX_USER2_EMAIL:'other@example.test',DEX_USER2_USERID:'other-id',DEX_USER3_EMAIL:'controller@example.test',DEX_USER3_USERID:'controller-id'});
  const state={tenantSlug:'collection-grant-test',entityCode:'TEST',entityName:'Synthetic',branches:[{code:'FTW',name:'Fort Worth'}],owner:{issuer:'https://identity.example.test/dex',dexUserId:'owner-id',operator:'synthetic',reason:'Fixture'}};
  const base=await bootstrapCompany(db.owner,state);
  const make=(id:string)=>provisionMembership(db.owner,{issuer:state.owner.issuer,subject:dexSubject(id),tenantId:base.tenantId,entityId:base.entityId,branchIds:base.branchIds,grants:[...operatingGrants],operator:'synthetic',reason:'Fixture'});
  const other=await make('other-id'),controller=await make('controller-id');
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'custom:preserved') WHERE id=ANY($1::uuid[])",[[other.id,controller.id]]);
  const beforeAudit=(await db.owner.query('SELECT count(*)::int n FROM roof_ops.identity_audit')).rows[0].n;
  const options={grantManagedClaimCollections:true as const,operator:'synthetic',reason:'Explicit collection activation'};
  const first=await grantManagedClaimCollections(db.owner,state,options);
  const second=await grantManagedClaimCollections(db.owner,state,{...options,targetDexEmail:'controller@example.test'});
  assert.equal(first.memberId,base.memberId);assert.equal(second.memberId,controller.id);
  assert.deepEqual(first.addedGrants,['claim-collections:read','claim-collections:write']);assert.deepEqual(second.addedGrants,first.addedGrants);
  assert.equal((await grantManagedClaimCollections(db.owner,state,options)).changed,false);
  assert.equal((await db.owner.query('SELECT count(*)::int n FROM roof_ops.identity_audit')).rows[0].n,beforeAudit+2);
  const rows=(await db.owner.query('SELECT id,grants FROM roof_ops.identity_member WHERE id=ANY($1::uuid[])',[[base.memberId,controller.id,other.id]])).rows;
  const grants=(id:string)=>rows.find(r=>r.id===id).grants as string[];
  for(const id of [base.memberId,controller.id]){assert.ok(grants(id).includes('claim-collections:read'));assert.ok(grants(id).includes('claim-collections:write'));assert.equal(grants(id).includes('claim-collections:export'),false);}
  assert.equal(grants(other.id).includes('claim-collections:read'),false);assert.ok(grants(other.id).includes('custom:preserved'));
  await assert.rejects(grantManagedClaimCollections(db.owner,state,{...options,targetDexEmail:'missing@example.test'}));
  assert.equal((await db.owner.query('SELECT count(*)::int n FROM roof_ops.identity_audit')).rows[0].n,beforeAudit+2);
  // Fail the audit INSERT after the membership UPDATE to prove the whole real
  // transaction rolls back; the wrapper never writes a fake audit record.
  const failAudit={connect:async()=>{
   const c=await db.owner.connect(),query=c.query.bind(c);
   (c as any).query=(...args:any[])=>typeof args[0]==='string'&&args[0].startsWith('INSERT INTO roof_ops.identity_audit')?Promise.reject(Error('synthetic audit failure')):(query as any)(...args);
   return c;
  }} as unknown as Pool;
  await assert.rejects(grantManagedClaimCollections(failAudit,state,{...options,targetDexEmail:'other@example.test'}),/synthetic audit failure/);
  const untouched=(await db.owner.query('SELECT grants FROM roof_ops.identity_member WHERE id=$1',[other.id])).rows[0].grants as string[];
  assert.equal(untouched.includes('claim-collections:read'),false);assert.equal(untouched.includes('claim-collections:write'),false);
  assert.equal((await db.owner.query('SELECT count(*)::int n FROM roof_ops.identity_audit')).rows[0].n,beforeAudit+2);
 }finally{for(const k of keys){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];}await db.close();}
});
