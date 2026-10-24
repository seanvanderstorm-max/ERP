import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {dexSubject,bootstrapCompany} from '../scripts/bootstrap-company.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';

test('dex static-password subjects are derived deterministically',()=>{
 // protobuf {user_id:"u1", conn_id:"local"} = 0a 02 75 31 12 05 6c 6f 63 61 6c, base64url without padding
 assert.equal(dexSubject('u1'),'CgJ1MRIFbG9jYWw');
 assert.equal(dexSubject('u1','ldap'),'CgJ1MRIEbGRhcA');
 assert.throws(()=>dexSubject(''),/userId/);
});

test('company bootstrap creates tenant, entity, branches and the first owner membership once',async()=>{const db=await setupDatabase();try{
 const input={tenantSlug:'pilot-roofing',entityCode:'PILOT',entityName:'Pilot Roofing LLC',branches:[{code:'FTW',name:'Fort Worth'},{code:'DAL',name:'Dallas'}],owner:{issuer:'https://erp.example.test/dex',dexUserId:'owner-1',operator:'bootstrap-test',reason:'First owner for the pilot company'}};
 const first=await bootstrapCompany(db.owner,input),again=await bootstrapCompany(db.owner,input);
 assert.equal(first.created,true);assert.equal(again.created,false);assert.deepEqual({...first,created:null},{...again,created:null});assert.equal(first.branchIds.length,2);assert.equal(first.subject,dexSubject('owner-1'));
 const scoped=(sql:string,params:unknown[])=>withScope(db.owner,{subject:'test',tenantId:first.tenantId,entityId:first.entityId,branchIds:first.branchIds,grants:[],requestId:'t'},async c=>(await c.query(sql,params)).rows);
 const tenant=await scoped('SELECT id FROM roof_ops.tenant WHERE slug=$1',['pilot-roofing']);assert.equal(tenant.length,1);assert.equal(tenant[0].id,first.tenantId);
 const members=await scoped('SELECT provider_subject,grants,branch_ids FROM roof_ops.identity_member WHERE issuer=$1 AND tenant_id=$2',[input.owner.issuer,first.tenantId]);assert.equal(members.length,1);assert.equal(members[0].provider_subject,first.subject);assert.deepEqual([...members[0].grants].sort(),[...operatingGrants].sort());assert.deepEqual([...members[0].branch_ids].sort(),[...first.branchIds].sort());
 await assert.rejects(bootstrapCompany(db.owner,{...input,owner:{...input.owner,dexUserId:undefined,subject:undefined}}),/subject/);
}finally{await db.close();}});
