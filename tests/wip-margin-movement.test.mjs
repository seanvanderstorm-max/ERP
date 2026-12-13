import test from 'node:test';
import assert from 'node:assert/strict';
import {marginDates,marginHead,marginSelection,verifiedMarginMovement} from '../src/lib/wip-margin-movement.mjs';
import {assignmentsPath} from '../src/lib/wip-policy-assignment.mjs';
import {bridgePath} from '../src/lib/wip-price-bridge.mjs';
import {forecastPath} from '../src/lib/wip-forecast.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1)},day='2026-11-03',h='a'.repeat(64);
const pin=(n,p)=>({id:id(n),revision:n,sha256:h,apiPath:p+'/revisions/'+n}),scope={job:'available',claim:'available',external:'available'};
const point=(p,f,price,cost)=>({cutoff:day,price:pin(p,bridgePath(j,day)),forecast:pin(f,forecastPath(j,day)),assignment:pin(1,assignmentsPath(j)+'/'+day),scope,
  priceCents:price,forecastCents:cost,marginCents:String(BigInt(price)-BigInt(cost))});
const revs={fromPriceRevision:1,fromForecastRevision:1,toPriceRevision:2,toForecastRevision:2},q=marginSelection(day,day,revs,revs,day);
const body={format:'roofus-wip-margin-movement-v1',jobId:j.id,from:point(1,1,'10000000','8000000'),to:point(2,2,'10400000','10800000'),effects:[{kind:'signed_price',amountCents:'400000'},
  {kind:'forecast_cost',amountCents:'-2800000'}],marginChangeCents:'-2400000',scopeChanged:false};
const report=async c=>({financialEffect:'none',comparison:{...c,sha256:await handoffReportHash(c)}});
test('signed price and cost effects reconcile through a negative final margin with exact source editions',async()=>{
  assert.equal(body.from.marginCents,'2000000');assert.equal(body.to.marginCents,'-400000');assert.ok(await verifiedMarginMovement(await report(body),j,q));
  const flipped={...body,effects:[body.effects[0],{kind:'forecast_cost',amountCents:'2800000'}]};assert.equal(await verifiedMarginMovement(await report(flipped),j,q),false);
  const changed={...body,to:{...body.to,scope:{...scope,claim:'restricted'}},scopeChanged:true};assert.ok(await verifiedMarginMovement(await report(changed),j,q));
  assert.equal(await verifiedMarginMovement(await report({...changed,scopeChanged:false}),j,q),false);
});
test('compares any saved edition while checking period ordering, source access and available ranges',async()=>{
  assert.throws(()=>marginSelection(day,day,{...revs,toPriceRevision:1,toForecastRevision:1},revs,day));assert.throws(()=>marginSelection(day,day,{...revs,toPriceRevision:3},revs,day));
  assert.throws(()=>marginDates(day,'2026-11-04',day));assert.ok(marginHead({jobId:j.id,cutoff:day,financialEffect:'none',revision:2300,sha256:h},j,day));
  assert.ok(await verifiedMarginMovement({comparison:null,restricted:true,financialEffect:'none'},j,q));
});
