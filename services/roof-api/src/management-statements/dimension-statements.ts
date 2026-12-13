import {proposalHash} from '../proposals/presentation.js';
import {totals} from './source-chart.js';
import {conflict,corrupt,edition,note,requireEvent,rule,type Env,type V} from './model.js';
export function approvedBasis(env:Env,value:V){
  const approval=requireEvent(env,value,'review_management_basis'),submission=requireEvent(env,approval.data.submission,'submit_management_basis');
  const basis=submission.result.basis;
  if(approval.data.decision!=='approve')return conflict('Select an independently approved attribution basis.');
  const {basisSha256,...contents}=basis;
  if(proposalHash(contents)!==basisSha256||approval.result.basisSha256!==basisSha256)return corrupt();
  const reportingContext={...basis.reportingContext,policy:{...basis.reportingContext.policy,approval:edition(approval),submission:edition(submission)}};
  return {approval,basis:{...basis,reportingContext} as V};
}
type Dimension='branch'|'department'|'center';
export function segmented(basis:V,dimension:Dimension){
  const field=dimension==='branch'?'branchId':dimension,lookup=dimension==='branch'?basis.branches:dimension==='department'?basis.departments:basis.centers;
  const groups:V[]=lookup.map((r:V)=>({key:dimension==='branch'?r.id:r.code,label:r.label,accounts:[]}));
  const assigned=new Map<string|null,V>(groups.map(g=>[g.key,g]));
  for(const row of basis.rows){
    const key=row[field];let g=assigned.get(key);
    if(!g){if(key!==null)return corrupt();g={key:null,label:'Unassigned',accounts:[]};groups.push(g);assigned.set(null,g);}
    g.accounts.push(row);
  }
  for(const group of groups){
    const amounts=new Map<string,bigint>();
    for(const row of group.accounts)amounts.set(row.account,(amounts.get(row.account)??0n)+BigInt(row.amountCents));
    group.accounts=basis.accounts.filter((a:V)=>amounts.has(a.code)).map((a:V)=>({code:a.code,label:a.label,classification:a.classification,amountCents:String(amounts.get(a.code))}));
    group.totals=totals(group.accounts);
  }
  const report={dimension,groups,month:basis.month,currency:basis.currency,company:basis.company,coverage:basis.coverage,
    basisSha256:basis.basisSha256,source:basis.seal,reportingContext:basis.reportingContext};
  return {...report,statementSha256:proposalHash(report)};
}
export function reportRule(phase:string,dimension:Dimension){
  return rule(phase,(env,d)=>{
    const {approval,basis}=approvedBasis(env,d.approval);
    return {data:{approval:edition(approval),reason:note(d.reason)},result:{statement:segmented(basis,dimension)}};
  });
}
