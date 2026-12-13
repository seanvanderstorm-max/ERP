import test from 'node:test';
import assert from 'node:assert/strict';
import {compareDeclaredInsuranceScopes} from '../src/lib/insurance-scope-comparison.mjs';

const line=(over={})=>({lineId:'L1',matchKey:'roof',unit:'square',quantityMilli:'1000',replacementCents:'100000',depreciationCents:'10000',taxCents:'5000',excluded:false,evidenceReference:'manual source line',...over});
const input=()=>({pairing:'operator_declared',currency:'USD',insurer:{sourceReference:'carrier document',lines:[line()]},contractor:{sourceReference:'contractor estimate',lines:[line({lineId:'R1'})]}});

test('compares only explicitly paired scopes and keeps source authority unverified',()=>{
 const v=input();v.contractor.lines=[line({lineId:'R1',quantityMilli:'1200',replacementCents:'110000',depreciationCents:'0',taxCents:'4000',excluded:true}),line({lineId:'R2',matchKey:'flashing'})];
 const before=structuredClone(v),out=compareDeclaredInsuranceScopes(v);assert.deepEqual(v,before);
 assert.deepEqual(out.differences.map(x=>x.code),['quantity_mismatch','replacement_mismatch','depreciation_mismatch','tax_mismatch','exclusion_mismatch','no_insurer_counterpart']);
 assert.equal(out.differences[0].insurerEvidenceReference,'manual source line');assert.equal(out.differences[0].contractorEvidenceReference,'manual source line');
 assert.equal(out.currency,'USD');assert.equal(out.sourceAuthority,'caller_declared_unverified');assert.equal(out.pairing,'operator_declared_not_verified');assert.equal(out.coverageDecision,'not_evaluated');assert.equal(out.financialEffect,'none');assert.equal(out.revenueRecognized,false);
});
test('does not compare quantities when declared units differ',()=>{
 const v=input();v.contractor.lines=[line({lineId:'R1',unit:'each',quantityMilli:'1'})];const out=compareDeclaredInsuranceScopes(v);
 assert.deepEqual(out.differences.map(x=>x.code),['unit_mismatch']);assert.equal(out.differences[0].insurerValue,'square');assert.equal(out.differences[0].contractorValue,'each');
});
test('reports unmatched declared lines without inferring a coverage outcome',()=>{
 const v=input(),out=compareDeclaredInsuranceScopes({...v,contractor:{...v.contractor,lines:[]}});
 assert.deepEqual(out.differences.map(x=>x.code),['no_contractor_counterpart']);assert.equal(out.differences[0].insurerLineId,'L1');assert.equal(out.coverageDecision,'not_evaluated');
});
test('rejects duplicate keys, unknown inputs, malformed quantities and missing evidence',()=>{
 const v=input();assert.throws(()=>compareDeclaredInsuranceScopes({...v,pairing:'automatic'}));
 assert.throws(()=>compareDeclaredInsuranceScopes({...v,insurer:{...v.insurer,lines:[line(),line({lineId:'L2'})]}}));
 assert.throws(()=>compareDeclaredInsuranceScopes({...v,insurer:{...v.insurer,lines:[line(),line({matchKey:'other'})]}}));
 for(const quantityMilli of ['-1','01','1.5','1e3','1000000000000000'])assert.throws(()=>compareDeclaredInsuranceScopes({...v,insurer:{...v.insurer,lines:[line({quantityMilli})]}}));
 assert.throws(()=>compareDeclaredInsuranceScopes({...v,insurer:{...v.insurer,lines:[line({evidenceReference:''})]}}));
 assert.throws(()=>compareDeclaredInsuranceScopes({...v,currency:'CAD'}));
 assert.throws(()=>compareDeclaredInsuranceScopes({...v,insurer:{...v.insurer,lines:[]},contractor:{...v.contractor,lines:[]}}));
 assert.throws(()=>compareDeclaredInsuranceScopes({...v,insurer:{...v.insurer,lines:Array.from({length:1001},(_,i)=>line({lineId:String(i),matchKey:String(i)}))}}));
 assert.throws(()=>compareDeclaredInsuranceScopes({...v,approved:true}));
});
