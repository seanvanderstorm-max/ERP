import {proposalHash} from '../proposals/presentation.js';
import {historical} from '../group-reporting/model.js';
import {loadGroup} from '../group-reporting/service.js';
import {activeAllocations} from './allocation.js';
import {coverage} from './coverage.js';
import {sourceChart} from './source-chart.js';
import {corrupt,edition,type Env,type V} from './model.js';
export async function managementBasis(env:Env){
  const chart=sourceChart(env),control=coverage(env),active=activeAllocations(env);
  const centers:V[]=env.book.centers,byCenter=new Map<string,V>(centers.map(c=>[c.code,c]));
  const rows:V[]=[],allocations:V[]=[];
  for(const a of control.rows){
    const record=active.get(a.account),assigned=new Map<string,bigint>();
    if(record){
      allocations.push({account:a.account,edition:edition(record),allocation:record.result.accountAllocation});
      for(const r of record.result.accountAllocation.slices)assigned.set(r.center,(assigned.get(r.center)??0n)+BigInt(r.amountCents));
    }
    for(const [center,amount] of [...assigned].sort(([a],[b])=>a<b?-1:a>b?1:0)){
      const d=byCenter.get(center);if(!d)return corrupt();
      rows.push({account:a.account,classification:a.classification,center,branchId:d.branchId,department:d.department,amountCents:String(amount)});
    }
    if(a.coverage!=='supported')rows.push({account:a.account,classification:a.classification,center:null,branchId:null,department:null,amountCents:a.unassignedCents});
    if([...assigned.values()].reduce((n,x)=>n+x,BigInt(a.unassignedCents))!==BigInt(a.companyCents))return corrupt();
  }
  const source=chart.seal,group=await loadGroup(env.c,env.ctx,source.id,source.revision);
  const sealed=historical(group,source,'seal_group_close');
  if(sealed.result.evidenceSha256!==env.book.close.evidenceSha256||!sealed.createdAt)return corrupt();
  const contributors=new Map<number,V>(),decisions=new Map<string,V>();
  for(const e of env.history){
    if(e.result.accountAllocation)decisions.set(e.result.accountAllocation.account,e);
    if(e.action==='withdraw_management_allocation')decisions.set(e.data.account,e);
  }
  const include=(e:V)=>{
    if(contributors.has(e.revision))return;
    contributors.set(e.revision,e);
    if(e.action==='allocate_shared_balance'){
      const driver=env.history[e.data.weights.revision-1],previous=e.result.accountAllocation.predecessor;
      if(!driver||driver.sha256!==e.data.weights.sha256)return corrupt();
      include(driver);
      if(previous){const prior=env.history[previous.revision-1];if(!prior||prior.sha256!==previous.sha256)return corrupt();include(prior);}
    }
  };
  for(const e of active.values())include(e);
  for(const e of decisions.values())include(e);
  for(const e of env.history)if(e.action==='attach_management_close'||e.action==='register_cost_center')include(e);
  const editions=[...contributors.values()].sort((a,b)=>a.revision-b.revision).map(e=>({...edition(e),actor:e.actor,action:e.action,
    ...(e.action==='reuse_budget_attribution'?{sourceAttributionActor:e.result.proof.attributedBy}:{})}));
  const policy={kind:'workbook_attribution_rules',editions,sha256:proposalHash({centers,allocations,editions,chartSha256:chart.chartSha256})};
  const reportingContext={entityId:env.ctx.entityId,sourceBookId:source.id,sourceBookTitle:env.book.close.sourceTitle,
    sourceBookKind:'sealed_company_reporting_workbook',basis:'accrual',periodStart:env.book.periodStart,cutoff:env.book.periodEnd,
    currency:'USD',definitionVersion:'roofus.management-statements.v1',sourceSealedAt:sealed.createdAt,sourceSeal:source,policy};
  const report={month:env.book.month,currency:'USD',basis:'accrual',book:'sealed_company_management_workpaper',entityId:env.ctx.entityId,reportingContext,
    periodStart:env.book.periodStart,periodEnd:env.book.periodEnd,definitionVersion:1,seal:chart.seal,evidenceSha256:env.book.close.evidenceSha256,
    accounts:chart.rows,centers,branches:env.book.branches as V[],departments:env.book.departments as V[],
    rows,allocations,company:chart.company,coverage:control,financialEffect:'none'};
  return {...report,basisSha256:proposalHash(report)};
}
