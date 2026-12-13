import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {coverFields,verifyCoverSheet} from '../src/lib/carrier-cover-sheet.mjs';
const digest='a'.repeat(64);
async function sample(amount='0'){
  const edition={id:'edition',revision:2,supplementId:'supplement',sha256:digest,sourceSha256:digest,report:{
    job:{number:'J1'},claim:{carrier:'Insurer',claimReference:'CL'},supplement:{title:'Roof',reference:'',requestedCents:amount}}};
  const decision={id:'review',decision:'approve',sha256:digest},coverSheet={carrier:'Insurer',claimReference:'CL',jobNumber:'J1',
    supplementTitle:'Roof',supplementReference:'',editionNumber:2,requestedCents:amount,currency:'USD'};
  const result={coverSheet,sha256:await handoffReportHash(coverSheet),binding:{supplementId:'supplement',editionId:'edition',
    editionRevision:2,editionSha256:digest,reviewId:'review',reviewSha256:digest,sourceSha256:digest}};
  return {edition,decision,result};
}
test('approved external cover fields retain zero, cents, and missing optional references',async()=>{
  for(const [amount,expected] of [['0','$0.00'],['1','$0.01'],['120099','$1200.99']]){
    const {edition,decision,result}=await sample(amount);
    const {sheet}=await verifyCoverSheet(result,edition,decision);const pairs=coverFields(sheet);
    assert.equal(new Map(pairs).get('Requested amount (USD)'),expected);assert.equal(new Map(pairs).has('Supplement reference'),false);
  }
});
test('extra private fields, different review or edition and changed content all prevent printing',async()=>{
  const {edition,decision,result}=await sample();
  const coverSheet={...result.coverSheet,internalNote:'For office only'};
  await assert.rejects(verifyCoverSheet({...result,coverSheet,sha256:await handoffReportHash(coverSheet)},edition,decision));
  await assert.rejects(verifyCoverSheet({...result,binding:{...result.binding,reviewId:'other'}},edition,decision));
  await assert.rejects(verifyCoverSheet({...result,sha256:'0'.repeat(64)},edition,decision));
  await assert.rejects(verifyCoverSheet(result,{...edition,revision:4},decision));
});
