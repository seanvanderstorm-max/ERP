import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectionGrantArguments,managedCollectionGrantAddition,managedDexCollectionTarget} from '../scripts/grant-managed-claim-collections.js';
import {managedTarget,type ExistingManagedMember} from '../scripts/refresh-hosted-grants.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {dexSubject} from '../scripts/bootstrap-company.js';

const state={tenantSlug:'pilot-roofing',entityCode:'PILOT',branches:[{code:'FTW'},{code:'DAL'}],owner:{issuer:'https://erp.example.test/dex',dexUserId:'owner-1'}};
const target=managedTarget(state);
const member:ExistingManagedMember={id:'9b4f33fe-3c28-4a9d-b243-f791f23072cb',issuer:target.issuer,provider_subject:target.subject,tenant_id:target.tenantId,entity_id:target.entityId,branch_ids:[...target.branchIds],grants:[...operatingGrants,'custom:preserved'],disabled_at:null};

test('only the explicitly requested collection read/write grants are added, preserving custom grants',()=>{
 const before=structuredClone(member),added=managedCollectionGrantAddition(member,target);
 assert.deepEqual(added,['claim-collections:read','claim-collections:write']);
 assert.equal(added.includes('claim-collections:export' as never),false);
 assert.deepEqual(member,before);
 assert.deepEqual(managedCollectionGrantAddition({...member,grants:[...member.grants,...added]},target),[]);
 assert.deepEqual(managedCollectionGrantAddition({...member,grants:[...member.grants,'claim-collections:read']},target),['claim-collections:write']);
});

test('disabled, scoped-down, custom-identity and incomplete managed memberships fail closed',()=>{
 assert.throws(()=>managedCollectionGrantAddition(undefined,target));
 assert.throws(()=>managedCollectionGrantAddition({...member,disabled_at:new Date()},target));
 assert.throws(()=>managedCollectionGrantAddition({...member,branch_ids:[target.branchIds[0]!]},target));
 assert.throws(()=>managedCollectionGrantAddition({...member,grants:member.grants.filter(g=>g!=='claims:write')},target));
 for(const key of ['issuer','provider_subject','tenant_id','entity_id'] as const)assert.throws(()=>managedCollectionGrantAddition({...member,[key]:'different'},target));
 assert.throws(()=>managedTarget({...state,owner:{...state.owner,grants:[...operatingGrants]}}));
});

test('operator CLI requires the exact state path, opt-in flag, operator and reason',()=>{
 const tail=['--grant-managed-claim-collections','--operator','release-operator','--reason','Activate collections'];
 assert.equal(collectionGrantArguments(['/state/company.json',...tail]).options.grantManagedClaimCollections,true);
 assert.equal(collectionGrantArguments(['/state/member-3.json',...tail]).file,'/state/member-3.json');
 for(const bad of ['/tmp/company.json','/state/member-0.json','/state/../company.json'])assert.throws(()=>collectionGrantArguments([bad,...tail]));
 assert.throws(()=>collectionGrantArguments(['/state/company.json','--yes',...tail.slice(1)]));
 assert.throws(()=>collectionGrantArguments(['/state/company.json',...tail.slice(0,-1),'']));
 assert.equal(collectionGrantArguments(['/state/company.json',...tail,'--dex-email-env','ROOF_COLLECTION_TARGET_EMAIL']).dexEmailFromEnv,true);
 assert.throws(()=>collectionGrantArguments(['/state/member-2.json',...tail,'--dex-email-env','ROOF_COLLECTION_TARGET_EMAIL']));
 assert.throws(()=>collectionGrantArguments(['/state/company.json',...tail,'--dex-email-env','OTHER_EMAIL']));
});

test('an exact unique configured Dex email resolves only its subject in the managed company scope',()=>{
 const env={DEX_OWNER_EMAIL:'owner@example.test',DEX_USER2_EMAIL:'staff@example.test',DEX_USER2_USERID:'staff-id',DEX_USER3_EMAIL:'controller@example.test',DEX_USER3_USERID:'controller-id'};
 const selected=managedDexCollectionTarget(state,env,'CONTROLLER@example.test');
 assert.deepEqual(selected,{...target,subject:dexSubject('controller-id')});
 assert.throws(()=>managedDexCollectionTarget(state,env,'missing@example.test'));
 assert.throws(()=>managedDexCollectionTarget(state,{...env,DEX_USER2_EMAIL:'CONTROLLER@example.test'},'controller@example.test'));
 assert.throws(()=>managedDexCollectionTarget(state,{...env,DEX_OWNER_EMAIL:'controller@example.test'},'controller@example.test'));
 assert.throws(()=>managedDexCollectionTarget(state,{...env,DEX_USER3_USERID:''},'controller@example.test'));
 assert.throws(()=>managedDexCollectionTarget(state,{...env,DEX_USER2_USERID:'controller-id'},'controller@example.test'));
 assert.throws(()=>managedDexCollectionTarget(state,{...env,DEX_USER3_USERID:'owner-1'},'controller@example.test'));
 assert.throws(()=>managedDexCollectionTarget(state,env,'owner@example.test'));
});
