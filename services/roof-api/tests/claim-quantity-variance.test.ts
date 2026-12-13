import assert from 'node:assert/strict';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('scope report subtracts exact comparable quantities without changing dollar-only worksheet evidence',async()=>{
  const f=await manualClaimFixture();
  try {
    const claimSha256=(await f.get('/carrier-estimate')).json().claimSha256;
    const base={claimSha256,expectedRevision:0,expectedSha256:null,estimateDate:f.day,sourceReference:'Measured roof scope'};
    const line=(code:string,quantity?:string,unit='SQ')=>({code,description:code,amountCents:'100',...(quantity?{quantity,unit}:{})});
    const carrier=await f.post('/carrier-estimate',{...base,lines:[
      line('SHINGLES','10.25'),line('PATCH','2.001'),line('EDGE','18','LF'),line('FELT','4'),line('LIFT'),line('RAKE','2','LF'),line('MISSING','0.001')
    ]});
    assert.equal(carrier.statusCode,201,carrier.body);
    const contractor=await f.post('/contractor-scope',{...base,lines:[
      line('SHINGLES','12.45'),line('PATCH','2'),line('EDGE','18.000','LF'),line('FELT','400','SF'),line('LIFT','1','DAY'),line('RAKE'),line('ADDED','999999999.999')
    ]});
    assert.equal(contractor.statusCode,201,contractor.body);
    const response=await f.get('/scope-comparison','reader');
    assert.equal(response.statusCode,200,response.body);
    const report=response.json();
    assert.deepEqual(Object.fromEntries(report.lines.map((row:{code:string;quantityVariance:unknown})=>[row.code,row.quantityVariance])),{
      SHINGLES:{quantity:'2.2',unit:'SQ'},PATCH:{quantity:'-0.001',unit:'SQ'},EDGE:{quantity:'0',unit:'LF'},
      FELT:null,LIFT:null,RAKE:null,MISSING:null,ADDED:null
    });
    assert.equal(report.differenceCents,'0');
    const prepared=await f.post('/variance-worksheet',{
      action:'prepare',expectedRevision:0,expectedSha256:null,carrierSha256:carrier.json().event.sha256,contractorSha256:contractor.json().event.sha256,
      decisions:['ADDED','MISSING'].map(code=>({code,disposition:'needs_clarification',note:'Present in one document only'}))
    });
    assert.equal(prepared.statusCode,201,prepared.body);
    const worksheet=prepared.json().event;
    assert.deepEqual(worksheet.lines.map((row:{code:string})=>row.code),['ADDED','MISSING']);
    for(const row of worksheet.lines)assert.equal(Object.hasOwn(row,'quantityVariance'),false);
    const history=await f.get('/variance-worksheet/history','reader');
    assert.equal(history.statusCode,200,history.body);
    assert.deepEqual(history.json().items,[worksheet]);
  } finally {await f.close();}
});
