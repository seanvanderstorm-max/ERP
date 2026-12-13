import test from 'node:test';
import assert from 'node:assert/strict';
import {actualCost,actualInventory,candidatePage,costCommand,costDraft,costSourcePath,selectionCommand,verifiedGroup} from '../src/lib/wip-cost-inventory.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},h='a'.repeat(64),h2='b'.repeat(64),day='2026-11-19';
const base={sourceSystem:'QuickBooks',accountReference:'Trade payables',vendorName:'Texas Supply',reference:'INV-730',lineReference:'1',evidenceKind:'invoice',category:'materials',
  accountingDate:day,serviceDate:null,description:'Membrane batch',amountCents:'3200000',evidence:{kind:'external_reference',reference:'Voucher',sha256:h},reason:null};
const stamp={id:id(5),revision:1,previousSha256:null,actor:'controller',createdAt:day+'T17:00:00Z',jobId:j.id,branchId:j.branchId,customerId:j.customerId,financialEffect:'none'};
const ext={...base,...stamp,sourceKind:'external_cost',sourceId:id(5),sha256:h,economicKey:h,bookStatus:'externally_recorded',apiPath:costSourcePath(j)+'/'+id(5)+'/revisions/1'};
const native={...ext,id:id(19),sourceId:id(19),sourceKind:'native_cost',sha256:h2,lineKey:'1',category:'material',bookStatus:'unconfirmed',apiPath:'/v1/jobs/'+j.id+'/wip-workpaper/native-cost-sources/'+id(19)+'/revisions/1/lines/1'};
const group={key:h,source:ext,reports:[ext,native],status:'available',reason:null};
const credit={...ext,id:id(6),sourceId:id(6),sha256:h2,economicKey:h2,reference:'CR-21',evidenceKind:'credit',amountCents:'-50000',apiPath:costSourcePath(j)+'/'+id(6)+'/revisions/1'};
const gc={key:h2,source:credit,reports:[credit],status:'available',reason:null},assignment={id:id(7),revision:1,sha256:h};
async function hash(v){return {...v,sha256:await handoffReportHash(v)};}
test('source register preserves source dates, signed credit cents and independently verifiable original edition',async()=>{
  const d={...costDraft(null),...base,serviceDate:'',evidenceKind:'credit',amount:'-500.00'};assert.equal(costCommand(null,d,day).amountCents,'-50000');
  assert.throws(()=>costCommand(null,{...d,amount:'500.00'},day));assert.throws(()=>costCommand(null,{...d,serviceDate:'2027-01-01'},day));
  const e=await hash({...stamp,sourceId:stamp.id,action:'record_cost',status:'pending',data:base,review:null});assert.ok(await actualCost(e,j));assert.equal(await actualCost({...e,data:{...base,amountCents:'1'}},j),false);
});
test('reports of one invoice line contribute once and separate negative credits reduce the saved total',async()=>{
  assert.ok(verifiedGroup(group,j,day));assert.ok(candidatePage({items:[group,gc],nextAfterKey:gc.key,scope:{native:'available',external:'restricted'},financialEffect:'none'},j,day,null));
  const cmd=selectionCommand({canSave:true,assignment,revision:0,sha256:null},new Map([[gc.key,gc],[group.key,group]]),'');assert.deepEqual(cmd.selections,[{key:h,sourceSha256:h},{key:h2,sourceSha256:h2}]);
  const inv={...stamp,cutoff:day,assignment,action:'select_costs',items:[group,gc],totalCents:'3150000'};assert.ok(await actualInventory(await hash(inv),j,day));
  assert.equal(await actualInventory(await hash({...inv,totalCents:'6350000'}),j,day),false);
  assert.equal(await actualInventory(await hash({...inv,items:[group,group]}),j,day),false);
  assert.equal(verifiedGroup(group,j,'2026-11-18'),false);
});
test('a conflict remains inspectable but cannot enter a selection; a deliberate zero-cost inventory is valid',async()=>{
  const g={...group,status:'conflict',source:null,reason:'Reported amounts differ.'};assert.ok(verifiedGroup(g,j,day));assert.throws(()=>selectionCommand({canSave:true,assignment},new Map([[h,g]]),''));
  assert.ok(await actualInventory(await hash({...stamp,cutoff:day,assignment,action:'select_costs',items:[],totalCents:'0'}),j,day));
});
