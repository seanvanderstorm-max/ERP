import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {supplementCommand} from '../src/supplements/service.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('staff can review equal-dollar source differences while legacy worksheet evidence and supplement capacities remain intact',async()=>{
  const f=await manualClaimFixture();
  try {
    const input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Printed scope'};
    const field={code:'FIELD',amountCents:'500',description:'Install roof'};
    const edge={code:'EDGE',amountCents:'0',description:'Edge detail',taxBasis:'Materials only'};
    const side={code:'LAB',amountCents:'0',description:'Additional labor'};
    const c=await f.post('/carrier-estimate',{...input,lines:[
      {...field,quantity:'20',unit:'SQ',scopeStatus:'excluded',scopeReason:'Upgrade',wasteBasis:'Gross roof',
        unitRateUsd:'10',rateUnit:'SQ',measuredQuantity:'1',measuredUnit:'SQ',purchaseQuantity:'2',purchaseUnit:'SQ',
        taxCents:'0',recoverableDepreciationCents:'10',rcvCents:'235'},edge
    ]});
    const r=await f.post('/contractor-scope',{...input,lines:[
      {...field,quantity:'18',unit:'SQ',scopeStatus:'included',scopeReason:'Repair scope',wasteBasis:'Net roof'},
      {...edge,taxBasis:' MATERIALS   ONLY ',sourceLocator:'Contractor page 5'},side
    ]});
    assert.equal(c.statusCode,201,c.body);assert.equal(r.statusCode,201,r.body);
    const report=(await f.get('/scope-comparison','reader')).json();
    const groups=Object.fromEntries(report.lines.map((row:{code:string;reviewReasons:string[]})=>[row.code,row.reviewReasons]));
    assert.deepEqual(groups,{EDGE:[],FIELD:['quantity','unit_rate','measured_quantity','purchase_quantity','waste_basis','inclusion','tax','depreciation','cash_value'],LAB:['source_only']});
    const decision=(code:string)=>({code,disposition:'pursue_supplement',note:'Review the scope without assigning additional dollars'});
    const firstBody={action:'prepare',expectedRevision:0,expectedSha256:null,carrierSha256:c.json().event.sha256,contractorSha256:r.json().event.sha256,
      decisions:[decision('LAB')]};
    const old=await f.post('/variance-worksheet',firstBody);assert.equal(old.statusCode,201,old.body);const legacy=old.json().event;
    assert.equal(Object.hasOwn(legacy,'reviewScope'),false);assert.equal(Object.hasOwn(legacy.lines[0],'reviewReasons'),false);
    const newBody={...firstBody,expectedRevision:1,expectedSha256:legacy.sha256,reviewScope:'source_facts'};
    assert.equal((await f.post('/variance-worksheet',newBody)).statusCode,400);
    const requested={...newBody,decisions:[decision('LAB'),decision('FIELD')]},key=randomUUID();
    const updated=await f.post('/variance-worksheet',requested,key);assert.equal(updated.statusCode,201,updated.body);
    const prepared=updated.json().event;assert.equal(prepared.reviewScope,'source_facts');assert.equal(prepared.differenceCents,'0');
    assert.deepEqual(prepared.lines.map((row:{code:string;reviewReasons:string[]})=>[row.code,row.reviewReasons]),[['FIELD',groups.FIELD],['LAB',groups.LAB]]);
    assert.equal((await f.post('/variance-worksheet',requested,key)).statusCode,200);
    const verify={action:'approve',expectedRevision:prepared.revision,expectedSha256:prepared.sha256};
    assert.equal((await f.post('/variance-worksheet',verify)).statusCode,403);
    const accepted=await f.post('/variance-worksheet',verify,randomUUID(),'reviewer');assert.equal(accepted.statusCode,201,accepted.body);
    assert.deepEqual(accepted.json().event.lines,prepared.lines);
    const supplement=(await supplementCommand(f.db.pool,f.writer,'create',{claimId:f.claim.id,claimRevision:1,data:{
      title:'Proposed extra scope',reference:'',description:'',requestedCents:'1250',responseCents:null,status:'draft',observedDate:'',notes:''}},randomUUID())).result.record;
    const progress=await f.app.inject({url:'/v1/supplements/'+supplement.id+'/worksheet-links',headers:{authorization:'reader'}});
    assert.equal(progress.statusCode,200,progress.body);assert.deepEqual(progress.json().eligibleLines,[]);
    assert.deepEqual((await f.get('/variance-worksheet/history?beforeRevision=2','reader')).json().items,[legacy]);
  } finally {await f.close();}
});
