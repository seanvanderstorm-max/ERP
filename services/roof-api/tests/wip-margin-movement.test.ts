import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {fileHead} from './helpers/depreciation-file.js';
import {approvedBranchPolicy,assignmentPath,assignPolicy} from './helpers/wip-assignment.js';
import {forecastFixture,observedCommitment} from './helpers/wip-forecast-detail.js';
import {changePath} from './helpers/wip-price.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
const path=(a:string,ap:number,af:number,b:string,bp:number,bf:number)=>'/wip-workpaper/margin-movement?'+new URLSearchParams({fromCutoff:a,fromPriceRevision:String(ap),fromForecastRevision:String(af),toCutoff:b,toPriceRevision:String(bp),toForecastRevision:String(bf)});
test('a signed $8,000 price change and $2,000 more forecast cost explain a $6,000 increase in gross final margin, with exact retained price and forecast editions',async()=>{
  const f=await forecastFixture();try{
    const price=async()=>wipSaved(await f.post(f.B,f.bridgeCommand((await f.get(f.B)).json()))),p1=await price();
    const estimates=(cents:string)=>({labor:{remainingEstimateCents:cents,eligibleRemainingEstimateCents:'0',basis:'Gross PM plan; eligibility still under review.'}});
    const f1=wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),estimates('4682700'))));assert.equal(f1.totals.forecastCents,'8000000');
    const pending=wipSaved(await f.post(changePath,f.observed('ROOF ADD 8','800000',proposalHash({signedChange:'ROOF ADD 8'}))));wipSaved(await f.verify(pending));const p2=await price();
    const f2=wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),estimates('4882700')))),url=path(f.cutoff,1,1,f.cutoff,2,2),r=(await f.get(url)).json();
    assert.equal(r.financialEffect,'none');const {sha256,...report}=r.comparison;assert.equal(proposalHash(report),sha256);
    assert.equal(report.from.priceCents,'10000000');assert.equal(report.from.forecastCents,'8000000');assert.equal(report.from.marginCents,'2000000');
    assert.equal(report.to.priceCents,'10800000');assert.equal(report.to.forecastCents,'8200000');assert.equal(report.to.marginCents,'2600000');assert.equal(report.marginChangeCents,'600000');
    assert.deepEqual(report.effects,[{kind:'signed_price',amountCents:'800000'},{kind:'forecast_cost',amountCents:'-200000'}]);
    for(const [p,e] of [[report.from.price,p1],[report.from.forecast,f1],[report.to.price,p2],[report.to.forecast,f2]])assert.equal((await f.app.inject({url:p.apiPath,headers:{authorization:'writer'}})).json().event.sha256,e.sha256);
    const costOnly=(await f.get(path(f.cutoff,2,1,f.cutoff,2,2))).json().comparison;assert.equal(costOnly.effects[0].amountCents,'0');
    assert.equal((await f.get(path(f.cutoff,2,2,f.cutoff,1,2))).statusCode,400);assert.equal((await f.get(path(f.cutoff,1,1,f.cutoff,9,2))).statusCode,404);
    wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),estimates('4999999'))));assert.deepEqual((await f.get(url)).json(),r);
  }finally{await f.close();}
});
test('different cutoffs can use their own signed bases, while mixing different assignments within one position or revealing private forecast data is prevented',async()=>{
  const f=await forecastFixture();try{
    wipSaved(await f.post(f.B,f.bridgeCommand((await f.get(f.B)).json())));wipSaved(await f.post(f.F,f.prepare(await f.forecastState())));
    const day='2025-11-30',policy=await approvedBranchPolicy(f,{name:'November cost policy'});
    const another=wipSaved(await f.post(assignmentPath+'/'+day,assignPolicy(f.obligations,policy.policy,policy.review)));
    const W='/wip-workpaper/cost-inventories/'+day,K='/wip-workpaper/cost-classifications/'+day,F='/wip-workpaper/forecasts/'+day,B='/wip-workpaper/price-bridges/'+day;
    wipSaved(await f.post(W,f.select([],(await f.get(W)).json())));wipSaved(await f.post(K,f.command([],(await f.get(K)).json())));
    wipSaved(await f.post(B,f.bridgeCommand((await f.get(B)).json())));wipSaved(await f.post(F,f.prepare((await f.get(F)).json())));
    const ordinary=(await f.get(path(f.cutoff,1,1,day,1,1))).json().comparison;assert.equal(ordinary.to.assignment.sha256,another.sha256);assert.equal(ordinary.scopeChanged,false);
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'signed-po.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nSigned PO\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    await f.observe(observedCommitment({evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}}));wipSaved(await f.post(F,f.prepare((await f.get(F)).json())));
    const hidden=(await f.get(path(f.cutoff,1,1,day,1,2),'restricted')).json();assert.deepEqual(hidden,{comparison:null,restricted:true,financialEffect:'none'});
    const replacement=wipSaved(await f.post(assignmentPath+'/'+f.cutoff,{...assignPolicy(f.obligations,policy.policy,policy.review),...fileHead(f.assignment),reason:'Revised assigned policy.'}));
    const b=wipSaved(await f.post(f.B,f.bridgeCommand((await f.get(f.B)).json())));assert.equal(b.data.assignment.sha256,replacement.sha256);
    assert.equal((await f.get(path(f.cutoff,1,1,f.cutoff,2,1))).statusCode,409);
  }finally{await f.close();}
});
