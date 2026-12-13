import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareRetainageReview} from '../src/commercial/retainage-preparation.js';

const base=()=>({asOf:'2026-11-30',positions:[
 {id:'customer-a',side:'customer_receivable',policy:'included_in_ar',sourceRef:'invoice 1',withheldDate:'2026-07-01',dueDate:'2026-10-31',retainedCents:'1000000',releases:[{id:'release-1',date:'2026-11-01',amountCents:'250000',sourceRef:'release record 1'}],conditions:[{key:'completion',status:'met',evidenceRef:'inspection 1'}],proposedReleaseCents:'300000'},
 {id:'sub-b',side:'subcontract_payable',policy:'separate_control',sourceRef:'bill 2',withheldDate:'2026-08-01',dueDate:null,retainedCents:'500000',releases:[] as Array<{id:string;date:string;amountCents:string;sourceRef:string}>,conditions:[{key:'lien waiver',status:'unknown',evidenceRef:null}],proposedReleaseCents:'100000'}
]});

test('declared receivable and payable balances remain separate and proposals are nonposting',()=>{
 const input=base(),before=structuredClone(input),r=prepareRetainageReview(input);assert.deepEqual(input,before);
 assert.equal(r.totals.customerRetainedReceivableCents,'750000');assert.equal(r.totals.subcontractRetainedPayableCents,'500000');
 assert.equal(r.totals.customerRetainedAlreadyIncludedInArCents,'750000');assert.equal(r.totals.customerRetainedSeparateControlCents,'0');
 assert.equal(r.totals.subcontractRetainedAlreadyIncludedInApCents,'0');assert.equal(r.totals.subcontractRetainedSeparateControlCents,'500000');
 assert.equal(r.positions[0]?.aging.bucket,'1_30_days');assert.equal(r.positions[0]?.aging.daysPastDue,30);
 assert.equal(r.positions[0]?.conditionAssessment,'currently_declared_undated_unverified');
 assert.equal(r.positions[0]?.releaseProposal.status,'declared_conditions_met_undated_unverified');
 assert.equal(r.positions[1]?.releaseProposal.status,'blocked');assert.deepEqual(r.positions[1]?.releaseProposal.blockers,['lien waiver']);
 assert.equal(r.currency,'USD');assert.equal(r.financialEffect,'none');assert.equal(r.postingAuthorized,false);assert.equal(r.sourceAuthority,'caller_declared_unverified');
});

test('release cannot exceed the retained balance and repeated release identifiers are rejected',()=>{
 const x=base();x.positions[0]!.proposedReleaseCents='750001';assert.throws(()=>prepareRetainageReview(x));
 const y=base();y.positions[0]!.releases.push({...y.positions[0]!.releases[0]!,amountCents:'800000'});assert.throws(()=>prepareRetainageReview(y));
 const z=base();z.positions[1]!.releases.push({...z.positions[0]!.releases[0]!});assert.throws(()=>prepareRetainageReview(z));
});

test('reused source references are flagged for review even when identifiers differ',()=>{
 const x=base();x.positions[1]!.sourceRef=' RELEASE RECORD 1 ';
 assert.deepEqual(prepareRetainageReview(x).duplicateSourceReferences,[{reference:'release record 1',occurrences:2}]);
});

test('release proposals need explicit met conditions with an evidence reference',()=>{
 const x=base();x.positions[0]!.conditions[0]!.evidenceRef=null as unknown as string;
 const r=prepareRetainageReview(x);assert.equal(r.positions[0]?.releaseProposal.status,'blocked');
 const y=base();y.positions[0]!.conditions[0]!.status='unmet';assert.equal(prepareRetainageReview(y).positions[0]?.releaseProposal.status,'blocked');
 const z=base();z.positions[0]!.proposedReleaseCents='0';assert.equal(prepareRetainageReview(z).positions[0]?.releaseProposal.status,'not_proposed');
});

test('invalid dates, policy and amounts fail closed',()=>{
 const x=base();x.positions[0]!.policy='included_in_ap';assert.throws(()=>prepareRetainageReview(x));
 const y=base();y.positions[0]!.releases[0]!.date='2026-12-01';assert.throws(()=>prepareRetainageReview(y));
 const z=base();z.positions[0]!.retainedCents='1e3';assert.throws(()=>prepareRetainageReview(z));
 const d=base();d.asOf='2026-02-30';assert.throws(()=>prepareRetainageReview(d));
 const dupe=base();dupe.positions[1]!.id='CUSTOMER-A';assert.throws(()=>prepareRetainageReview(dupe));
});

test('aging boundaries use the declared as-of date and never infer an undated due date',()=>{
 const x=base();assert.equal(prepareRetainageReview(x).positions[1]?.aging.bucket,'undated');
 x.positions[0]!.dueDate='2026-11-30';assert.deepEqual(prepareRetainageReview(x).positions[0]?.aging,{bucket:'not_past_due',daysPastDue:0});
 x.positions[0]!.dueDate='2026-10-01';assert.equal(prepareRetainageReview(x).positions[0]?.aging.bucket,'31_60_days');
 x.positions[0]!.dueDate='2026-09-01';assert.equal(prepareRetainageReview(x).positions[0]?.aging.bucket,'61_90_days');
 x.positions[0]!.dueDate='2026-08-31';assert.equal(prepareRetainageReview(x).positions[0]?.aging.bucket,'over_90_days');
 x.positions[0]!.releases[0]!.amountCents='1000000';x.positions[0]!.proposedReleaseCents='0';assert.equal(prepareRetainageReview(x).positions[0]?.aging.bucket,'no_retained_balance');
});

test('cent amounts remain exact beyond JavaScript safe integer limits',()=>{
 const x=base();x.positions[0]!.retainedCents='9007199254740995';x.positions[0]!.releases=[];x.positions[0]!.proposedReleaseCents='9007199254740994';
 assert.equal(prepareRetainageReview(x).totals.customerRetainedReceivableCents,'9007199254740995');
});
