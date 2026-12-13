import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {checkedCountPage,checkedVariance,compareCountDate,countDifference,countInput,countQuantities} from '../src/lib/physical-stock-counts.mjs';

const branch=randomUUID(),stockId=randomUUID(),cutoff='2026-11-21';
const data={itemCode:'LAM',itemName:'Laminated shingles',unit:'bundle',location:'Warehouse',bin:'',countDate:cutoff,
  sourceReference:'Count sheet 7',ownershipBasis:'Vendor bundles are separately tagged',usable:'12',damaged:'2',quarantined:'0',thirdParty:'5'};
async function edition(input,revision,status,previousSha256){
  const body={id:randomUUID(),stockId,branchId:branch,revision,previousSha256,actor:randomUUID(),createdAt:'2026-11-21T18:00:00Z',
    status,action:status==='pending'?'record_count':'review_count',data:input,reason:revision===1?null:'Counted again',quantities:countQuantities(input),financialEffect:'none'};
  return {...body,sha256:await handoffReportHash(body)};
}
test('physical counts separate ownership from condition and retain thousandths at the per-bucket limit',()=>{
  assert.deepEqual(countQuantities(data),{usable:'12',damaged:'2',quarantined:'0',thirdParty:'5',companyOwned:'14',physical:'19'});
  const large={...data,usable:'999999999999.999',damaged:'0.001',quarantined:'0.005',thirdParty:'0.015'};
  assert.equal(countQuantities(large).physical,'1000000000000.02');
  assert.equal(countQuantities(large).companyOwned,'1000000000000.005');
  for(const value of ['',null,'-1','0.0001','1e1','1000000000000'])assert.throws(()=>countInput({...data,damaged:value}));
  assert.equal(countInput({...data,usable:'012.500'}).usable,'12.5');
  assert.equal(countInput(data).bin,null);
});
test('the register validates accepted quantities separately from the latest count activity',async()=>{
  const record=countInput(data),accepted=await edition(record,2,'accepted','1'.repeat(64));
  const pending=await edition({...record,countDate:'2026-11-20',usable:'10'},3,'pending',accepted.sha256);
  const report={branchId:branch,cutoff,items:[{stockId,latest:pending,accepted}],financialEffect:'none',canRecord:true,nextAfterId:null};
  assert.equal((await checkedCountPage(report,branch,cutoff)).items[0].accepted.quantities.physical,'19');
  await assert.rejects(checkedCountPage(report,randomUUID(),cutoff));
  await assert.rejects(checkedCountPage({...report,items:[...report.items,...report.items]},branch,cutoff));
  const altered=structuredClone(report);altered.items[0].accepted.quantities.usable='19';
  await assert.rejects(checkedCountPage(altered,branch,cutoff));
  const changedSource=structuredClone(report);changedSource.items[0].latest.data.sourceReference='Other count';
  await assert.rejects(checkedCountPage(changedSource,branch,cutoff));
});
test('count comparisons preserve signed thousandths, same-day order and exact explanation sources',async()=>{
  const first=await edition(countInput({...data,usable:'999999999999.999',damaged:'0.125',thirdParty:'0'}),2,'accepted','1'.repeat(64));
  const second=await edition(countInput({...data,usable:'0.001',damaged:'0.375',thirdParty:'2'}),4,'accepted','3'.repeat(64));
  assert.ok(compareCountDate(first,second)<0);
  const delta=countDifference(first.data,second.data);
  assert.deepEqual(delta,{usable:'-999999999999.998',damaged:'0.25',quarantined:'0',thirdParty:'2',companyOwned:'-999999999999.748',physical:'-999999999997.748'});
  const note={id:randomUUID(),branchId:branch,stockId,fromRevision:2,toRevision:4,fromSha256:first.sha256,toSha256:second.sha256,reason:'Count sheets reconciled.',
    actor:randomUUID(),createdAt:'2026-11-21T19:00:00Z',financialEffect:'none'};
  const explanation={...note,sha256:await handoffReportHash(note)};
  const report={from:first,to:second,delta,canExplain:false,financialEffect:'none',explanation};
  assert.equal((await checkedVariance(report,first,second)).explanation.reason,note.reason);
  await assert.rejects(checkedVariance({...report,delta:{...delta,physical:'0'}},first,second));
  await assert.rejects(checkedVariance({...report,explanation:{...explanation,reason:'Different explanation'}},first,second));
  await assert.rejects(checkedVariance(report,second,first));
});
