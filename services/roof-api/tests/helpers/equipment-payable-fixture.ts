import {createRecord} from '../../src/commands/receipt.js';
import {withScope} from '../../src/db/scope.js';
import {handoffCommand,handoffRead} from '../../src/handoff/service.js';
import {proposalHash} from '../../src/proposals/presentation.js';
import {payableFixture} from './payable-fixture.js';
import {texasAccountingDay} from './cost-fixture.js';
import type {warehouse} from './warehouse.js';

export async function equipmentPayables(f:Awaited<ReturnType<typeof warehouse>>){
  const native=await payableFixture(f.db,false,'accrual',false,texasAccountingDay()),branches=[...native.writer.branchIds],tax=await native.prepareTax();
  for(const user of [f.admin,f.reviewer]){
    await withScope(f.db.owner,user,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[user.subject,branches]));
    Object.assign(user,{branchIds:branches});
  }
  const extra=(await createRecord(f.db.pool,native.writer,{kind:'jobs',key:'equipment-second-job',
    payload:{branchId:native.job.branchId,customerId:native.job.customerId,propertyId:native.job.propertyId,number:'EQUIP-2',name:'Secondary equipment cost job',state:'draft'}})).result.record;
  const all=await handoffRead(f.db.pool,native.writer,'sources',{jobId:native.job.id}) as any;
  const policy=all.handoffs.find((r:any)=>r.root.kind==='policy');
  async function bill(amountCents:string,tag:string,kind:'bill'|'credit'='bill'){
    const amounts={baseCents:amountCents,taxCents:'0',freightCents:'0',discountCents:'0'};
    const baseSource=native.sourceData;
    const prepared=(await native.createCost('source',{...baseSource,evidenceKind:kind==='credit'?'credit':'invoice',title:'Supplier evidence '+tag,reference:tag,
      lines:[{...baseSource.lines[0],...amounts,quantity:'1',disputedCents:'0',description:'Equipment supplier charge '+tag,notes:'One separately priced supplier line.'}]},tag+'-source')).result.record;
    const source={id:prepared.id,versionId:(await native.acceptCost(prepared.id)).result.versionId};
    const base=native.allocationData(source);
    const allocated=(await native.createCost('allocation',{...base,title:'Actual expense '+tag,lines:[{...base.lines[0],...amounts,quantity:'1'}]},tag+'-allocation')).result.record;
    const av=(await native.acceptCost(allocated.id)).result.versionId;
    const md={...native.matchData({id:policy.id,versionId:policy.effective.versionId}),allocationId:allocated.id,allocationVersionId:av,bindings:[]};
    const match=(await native.createHandoff('match',md,tag+'-match')).result.record;
    const exceptions=match.packet.calculation.checks.filter((c:any)=>c.status==='blocked'&&c.canOverride)
      .map((c:any)=>({checkKey:c.key,reason:'Matching reviewed against the independent synthetic source for '+tag,evidence:native.evidence}));
    await handoffCommand(f.db.pool,native.writer,'update',{data:{...md,exceptions}},tag+'-exceptions',match.id,1);
    const accepted=(await native.acceptHandoff(match.id,2)).result;
    const pkg=(await native.createHandoff('package',{...native.packageData({id:match.id,versionId:accepted.versionId}),reference:'EQUIP-'+tag},tag+'-package')).result.record;
    const packageVersionId=(await native.acceptHandoff(pkg.id)).result.versionId;
    const readiness=(await native.createFinance('readiness',{...native.readinessData(native.foundation),packageId:pkg.id,packageVersionId},tag+'-readiness')).result.record;
    const rv=(await native.acceptFinance(readiness.id)).result.versionId;
    const built=(await native.createPayable(kind,{...native.payableData(tax),...(kind==='credit'?{dueDate:null}:{}),sourceId:source.id,sourceVersionId:source.versionId,
      allocationIds:[allocated.id],readiness:[{readinessId:readiness.id,readinessVersionId:rv}]},tag+'-bill')).result.record;
    await native.acceptPayable(built.id);
    const document=(await native.getPayable(built.id)).effectiveRecord,line=document.packet.calculation.lines[0];
    if(String(line.amountCents)!==(kind==='credit'?'-':'')+amountCents)throw Error('Incorrect equipment fixture source amount.');
    return {recordId:document.id,revision:document.revision,sha256:proposalHash(document),allocationId:line.allocationId,lineKey:line.key};
  }
  const job={id:native.job.id,revision:native.job.revision},otherJob={id:extra.id,revision:extra.revision},vendor={id:native.vendor.id,revision:native.vendor.revision};
  return {native,bill,vendor,job,otherJob};
}
