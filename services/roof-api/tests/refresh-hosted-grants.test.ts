import {test} from 'node:test';
import assert from 'node:assert/strict';
import {managedTarget,managedGrantAddition,managedReleaseGrants,requiredLegacyGrants,assertManagedActiveBranches,refreshArguments,type ExistingManagedMember} from '../scripts/refresh-hosted-grants.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {dexSubject} from '../scripts/bootstrap-company.js';

const state={tenantSlug:'pilot-roofing',entityCode:'PILOT',branches:[{code:'FTW'},{code:'DAL'}],owner:{issuer:'https://erp.example.test/dex',dexUserId:'owner-1'}};
const target=managedTarget(state);
const member:ExistingManagedMember={id:'9b4f33fe-3c28-4a9d-b243-f791f23072cb',issuer:target.issuer,provider_subject:target.subject,tenant_id:target.tenantId,entity_id:target.entityId,branch_ids:[...target.branchIds],grants:[...requiredLegacyGrants,'custom:preserved'],disabled_at:null};

test('managed refresh adds only this release grants and preserves original member values',()=>{
 const before=structuredClone(member),added=managedGrantAddition(member,target);
 assert.equal(added.length,46);
 assert.equal(requiredLegacyGrants.length,165);
 assert.deepEqual(added,[...managedReleaseGrants]);
 assert.ok(added.every(g=>/^(supplements|claims|job-identity|bank-adjustment-shadow|bank-adjustments|bank-reviews|bank-preparation|openings|disbursements|disbursement-shadow|supplier-statements):/.test(g)));
 assert.equal(added.includes('finance:entity' as never),false);
 assert.deepEqual(member,before);
 assert.deepEqual(managedGrantAddition({...member,grants:[...member.grants,...added]},target),[]);
 assert.deepEqual([...requiredLegacyGrants,...managedReleaseGrants].sort(),[...operatingGrants].sort());
});

test('a Phase 6F full-access member gains the explicit Phase 6G and Phase 6O grants',()=>{
 const prior=managedReleaseGrants.filter(g=>!g.startsWith('bank-adjustment-shadow:')&&!g.startsWith('job-identity:'));
 const existing={...member,grants:[...requiredLegacyGrants,...prior,'custom:kept']};
 const before=structuredClone(existing),added=managedGrantAddition(existing,target);
 assert.deepEqual([...added].sort(),['bank-adjustment-shadow:read','bank-adjustment-shadow:write','bank-adjustment-shadow:submit','bank-adjustment-shadow:review','bank-adjustment-shadow:post','bank-adjustment-shadow:export','job-identity:read','job-identity:write','job-identity:review','job-identity:apply'].sort());
 assert.deepEqual(existing,before);
 assert.deepEqual(managedGrantAddition({...existing,grants:[...existing.grants,...added]},target),[]);
});

test('a Phase 6N managed full-access member receives only the three job identity grants',()=>{
 const prior=managedReleaseGrants.filter(g=>!g.startsWith('job-identity:'));
 const existing={...member,grants:[...requiredLegacyGrants,...prior,'custom:kept']};
 const before=structuredClone(existing),added=managedGrantAddition(existing,target);
 assert.deepEqual([...added].sort(),['job-identity:read','job-identity:write','job-identity:review','job-identity:apply'].sort());
 assert.deepEqual(existing,before);
 assert.deepEqual(managedGrantAddition({...existing,grants:[...existing.grants,...added]},target),[]);
});

test('a Phase 6O managed full-access member receives only the apply grant',()=>{
 const existing={...member,grants:[...requiredLegacyGrants,...managedReleaseGrants.filter(g=>g!=='job-identity:apply')]};
 assert.deepEqual(managedGrantAddition(existing,target),['job-identity:apply']);
 assert.deepEqual(managedGrantAddition({...existing,grants:[...existing.grants,'job-identity:apply']},target),[]);
});

test('managed refresh refuses disabled, narrow and mismatched identity or tenant/entity memberships',()=>{
 assert.throws(()=>managedGrantAddition(undefined,target),/existing managed/);
 assert.throws(()=>managedGrantAddition({...member,disabled_at:new Date()},target),/Disabled/);
 assert.throws(()=>managedGrantAddition({...member,grants:member.grants.filter(g=>g!=='documents:delete')},target),/eligible/);
 assert.throws(()=>managedGrantAddition({...member,branch_ids:[]},target),/eligible/);
 assert.throws(()=>managedGrantAddition({...member,branch_ids:[target.branchIds[0]!]},target),/exactly match/);
 assert.throws(()=>managedGrantAddition({...member,branch_ids:[...target.branchIds,'f7b11fe5-7ad9-4ef5-94eb-1f4785098c31']},target),/exactly match/);
 assert.deepEqual(managedGrantAddition({...member,branch_ids:[...target.branchIds].reverse()},target),managedReleaseGrants);
 for(const field of ['issuer','provider_subject','tenant_id','entity_id'] as const)assert.throws(()=>managedGrantAddition({...member,[field]:'different'},target),/exact existing/);
});

test('managed refresh requires state and existing scope to cover every active entity branch',()=>{
 assert.doesNotThrow(()=>assertManagedActiveBranches(target,[...target.branchIds]));
 // A previously disabled declared branch may remain in both unchanged scopes.
 assert.doesNotThrow(()=>assertManagedActiveBranches(target,[target.branchIds[0]!]));
 assert.throws(()=>assertManagedActiveBranches(target,[]),/every current active/);
 assert.throws(()=>assertManagedActiveBranches(target,[...target.branchIds,'f7b11fe5-7ad9-4ef5-94eb-1f4785098c31']),/every current active/);
});

test('operator state derives stable bootstrap identity and refuses custom grants or ambiguous subjects',()=>{
 assert.equal(target.subject,dexSubject('owner-1'));
 assert.deepEqual(managedTarget({...state,owner:{issuer:state.owner.issuer,subject:target.subject}}),target);
 assert.deepEqual(managedTarget(structuredClone(state)),target);
 assert.notEqual(managedTarget({...state,tenantSlug:'another-company'}).tenantId,target.tenantId);
 assert.notEqual(managedTarget({...state,entityCode:'SECOND'}).entityId,target.entityId);
 assert.throws(()=>managedTarget({...state,owner:{...state.owner,grants:['scope:read']}}),/Custom owner.grants/);
 assert.throws(()=>managedTarget({...state,owner:{...state.owner,subject:'different'}}),/Unambiguous/);
 assert.throws(()=>managedTarget({...state,owner:{issuer:state.owner.issuer}}),/Unambiguous/);
 assert.throws(()=>managedTarget({...state,owner:{...state.owner,issuer:'https://user:password@example.test'}}),/issuer/);
 assert.throws(()=>managedTarget({...state,branches:[]}),/company state/);
});

test('refresh CLI requires explicit upgrade/operator/reason and an exact mounted state file path',()=>{
 const tail=['--upgrade-managed-full-access','--operator','release-operator','--reason','Phase 6C managed module access'];
 for(const file of ['/state/company.json','/state/member-2.json'])assert.equal(refreshArguments([file,...tail]).file,file);
 for(const file of ['company.json','/tmp/company.json','/state/../company.json','/state/member-0.json','/state/company.json/extra'])assert.throws(()=>refreshArguments([file,...tail]),/Usage/);
 assert.throws(()=>refreshArguments(['/state/company.json']),/Usage/);
 assert.throws(()=>refreshArguments(['/state/company.json','--yes',...tail.slice(1)]),/Usage/);
 assert.throws(()=>refreshArguments(['/state/company.json',...tail.slice(0,-1),'']),/Usage/);
});


test('a Phase 6T managed full-access member receives only claim intake grants',()=>{
 const existing={...member,grants:[...requiredLegacyGrants,...managedReleaseGrants.filter(g=>!g.startsWith('claims:'))]};
 assert.deepEqual(managedGrantAddition(existing,target),['claims:read','claims:write']);
 assert.deepEqual(managedGrantAddition({...existing,grants:[...existing.grants,'claims:read','claims:write']},target),[]);
});

test('a Phase 6U full-access member gains only supplement grants',()=>{
 const existing={...member,grants:[...requiredLegacyGrants,...managedReleaseGrants.filter(g=>!g.startsWith('supplements:'))]};
 assert.deepEqual(managedGrantAddition(existing,target),['supplements:read','supplements:write']);
});
