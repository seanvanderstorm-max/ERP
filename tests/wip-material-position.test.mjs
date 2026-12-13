import test from 'node:test';
import assert from 'node:assert/strict';
import {materialPath,movementCommand,validMaterialDetail,validMaterialPosition} from '../src/lib/wip-material-position.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {costSourcePath,inventoryPath} from '../src/lib/wip-cost-inventory.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-11-10',h='a'.repeat(64),pin={id:id(5),revision:1,sha256:h};
const source={...pin,sourceKind:'external_cost',sourceId:pin.id,jobId:j.id,customerId:j.customerId,economicKey:h,reference:'TX-33',lineReference:'1',vendorName:'Supply',category:'materials',amountCents:'120000',
  accountingDate:day,serviceDate:null,bookStatus:'externally_recorded',evidenceKind:'invoice',apiPath:costSourcePath(j)+'/'+pin.id+'/revisions/1'};
const position=(stored,installed)=>({sourceCents:'120000',storedCents:String(stored),installedFromStorageCents:String(installed),untrackedCents:String(120000-stored-installed),locations:stored?[{location:'Main yard',storedCents:String(stored)}]:[]});
const r={key:h,source,inventory:{...pin,apiPath:inventoryPath(j,day)+'/revisions/1'},policy:pin,applicableRules:[],classification:null,classificationPath:null,
  canRecord:true,sourceCurrent:true,financialEffect:'none',history:[],position:position(0,0),revision:0,sha256:null,lastSourceSha256:null};
const evidence={kind:'external_reference',reference:'Signed inventory count',sha256:'b'.repeat(64)},form={location:'Main yard',amount:'900',movementDate:day,reason:'Documented warehouse receipt.',evidence};
const common={jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:day,key:h,inventory:r.inventory,policy:pin,source,actor:'field',createdAt:day+'T18:00:00Z',
  location:form.location,movementDate:day,reason:form.reason,evidence,target:null,financialEffect:'none'};
async function hash(o){return {...o,sha256:await handoffReportHash(o)};}
test('storage and installation draw on the original cost, preserving location capacity and exact cents',async()=>{
  assert.ok(await validMaterialDetail(r,j,day,h));assert.equal(movementCommand(r,day,'store_material',null,form).amountCents,'90000');
  const a=await hash({...common,id:id(11),action:'store_material',revision:1,previousSha256:null,amountCents:'90000',position:position(90000,0)});
  const stored={...r,history:[a],lastSourceSha256:h,sha256:a.sha256,revision:1,position:a.position};
  assert.ok(await validMaterialDetail(stored,j,day,h));assert.throws(()=>movementCommand(stored,day,'install_material',null,{...form,amount:'901'}));
  assert.throws(()=>movementCommand(stored,day,'install_material',null,{...form,location:'Other yard',amount:'1'}));
  const b=await hash({...common,id:id(12),action:'install_material',revision:2,previousSha256:a.sha256,amountCents:'30000',position:position(60000,30000)});
  const installed={...stored,history:[a,b],sha256:b.sha256,revision:2,position:b.position};assert.ok(await validMaterialDetail(installed,j,day,h));
  const newSource={...source,amountCents:'70000',sha256:'d'.repeat(64)},reverse=await hash({...common,source:newSource,id:id(13),action:'reverse_material',revision:3,
    previousSha256:b.sha256,trackingSourceSha256:h,amountCents:'30000',target:{id:b.id,sha256:b.sha256,revision:b.revision},position:position(90000,0)});
  const tracked={...installed,source:newSource,sourceCurrent:false,history:[a,b,reverse],revision:3,sha256:reverse.sha256,position:reverse.position};
  assert.ok(await validMaterialDetail(tracked,j,day,h));
  assert.equal(movementCommand(tracked,day,'reverse_material',a,form).targetSha256,a.sha256);
  const wrong=await hash({...common,id:id(12),action:'install_material',revision:2,previousSha256:a.sha256,amountCents:'30000',position:position(90000,30000)});
  assert.equal(await validMaterialDetail({...installed,history:[a,wrong],sha256:wrong.sha256,position:wrong.position},j,day,h),false);
});
test('a correction pins an original movement and a revised source cannot create space for overdrawn balances',()=>{
  assert.ok(validMaterialPosition(position(60000,30000)));assert.equal(validMaterialPosition({...position(60000,30000),untrackedCents:'60000'}),false);
  assert.throws(()=>movementCommand({...r,position:position(60000,30000),source:{...source,amountCents:'85000'},sourceCurrent:false},day,'reconcile_material_source',null,form));
  assert.throws(()=>movementCommand({...r,laterMovements:true},day,'store_material',null,form));
  const target={...pin,action:'install_material'};assert.equal(movementCommand(r,day,'reverse_material',target,form).targetSha256,h);
  assert.ok(materialPath(j,day).endsWith('/materials'));
});
