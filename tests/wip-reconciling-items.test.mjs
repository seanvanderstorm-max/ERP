import test from 'node:test';
import assert from 'node:assert/strict';
import {controlPath} from '../src/lib/wip-external-control-comparison.mjs';
import {itemCommand,itemsPath,validItemEvent,validItemPage} from '../src/lib/wip-reconciling-items.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',h='a'.repeat(64),itemId=id(17);
const pin=(path,n)=>({id:id(60+n),revision:n,sha256:h,apiPath:path+'/revisions/'+n}),control={...pin(controlPath(j,day),2),cutoff:day};
const start={jobId:j.id,cutoff:day,items:[],nextAfterId:null,canOpen:true,control,differenceCents:'1537',financialEffect:'none'};
const draft={owner:'J. Jones',date:day,dueDate:'2026-09-25',request:'Provide original GL entry.',reason:'Reconcile control difference.'};
test('an assigned, overdue item retains its original control across subsequent cutoffs',async()=>{
  const command=itemCommand('open',start,draft,day);assert.equal(command.controlSha256,control.sha256);assert.equal(command.dueDate,'2026-09-25');
  const facts={itemId,originCutoff:day,date:day,owner:draft.owner,dueDate:draft.dueDate,evidenceRequest:draft.request,differenceCents:'1537',status:'open',disposition:null,control};
  const row={...facts,event:pin(itemsPath(j)+'/'+itemId,1)};assert.ok(validItemPage({...start,items:[row]},j,day,'open',null));
  assert.ok(validItemPage({...start,cutoff:'2026-10-20',control:null,differenceCents:null,canOpen:false,items:[row]},j,'2026-10-20','open',null));
  assert.equal(validItemPage({...start,items:[{...row,date:'2026-10-15'}]},j,day,'open',null),false);
  const e={...facts,id:id(20),jobId:j.id,branchId:j.branchId,customerId:j.customerId,action:'open_reconciling_item',revision:1,previousSha256:null,actor:'Controller',createdAt:day+'T18:00:00Z',reason:draft.reason,financialEffect:'none'};
  assert.ok(await validItemEvent({...e,sha256:await handoffReportHash(e)},j));
});
test('dated resolution requires evidence and a staff decision, and cannot be backdated ahead of assignment',()=>{
  const details={item:{originCutoff:day,date:'2026-10-08'},latest:{revision:2,sha256:h},canAssign:true,canResolve:true};
  const evidence={kind:'external_reference',reference:'GL correction',sha256:h},resolve={...draft,date:'2026-10-11',kind:'reconciled',evidence};
  assert.equal(itemCommand('resolve',details,resolve,'2026-10-12').expectedRevision,2);assert.throws(()=>itemCommand('resolve',details,{...resolve,date:day},'2026-10-12'));
  assert.throws(()=>itemCommand('resolve',{...details,canResolve:false},resolve,'2026-10-12'));assert.throws(()=>itemCommand('open',{...start,differenceCents:'0'},draft,day));
});
