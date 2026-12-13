import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {factVisibility} from './contract-facts.js';
import {accountingCutoff,assignmentHistory,jobWorkpaperMaps} from './policy-assignments.js';
import {bridgePin,bridgeVisibility,currentPricePreview,priceHistory} from './price-bridge.js';
import {signedJobAccess} from './signed-job-base.js';

type Assignments=Awaited<ReturnType<typeof assignmentHistory>>;
const datedDelta=(a:string|null,b:string|null)=>a===null||b===null?null:String(BigInt(b)-BigInt(a));
function sameEconomicChange(a:V,b:V){
  if(a.sourceKind===b.sourceKind&&a.changeId===b.changeId)return true;
  const seen=new Set<string>([a.originalInstrumentSha256,a.instrumentSha256,...a.priorInstrumentSha256s]);
  return [b.originalInstrumentSha256,b.instrumentSha256,...b.priorInstrumentSha256s].some(k=>seen.has(k));
}
const movement=(before:V|null,after:V|null)=>{
  const row=after??before!,beforeCents=before?.amountCents??'0',afterCents=after?.amountCents??'0';
  const kind=!before?'entered':!after?'removed':before.sha256===after.sha256?'unchanged':'revised';
  return {key:proposalHash([before?.changeId??null,after?.changeId??null,row.originalInstrumentSha256]),kind,before,after,beforeCents,afterCents,deltaCents:String(BigInt(afterCents)-BigInt(beforeCents))};
};
function pairMovements(before:V[],after:V[],cutoff:string){
  const movements:V[]=[],conflicts:V[]=[],claimed=new Set<V>(),ambiguous=new Set<V>();
  for(const previous of before){
    const matches=after.filter(row=>sameEconomicChange(previous,row));
    if(matches.length>1||matches.length===1&&before.filter(row=>sameEconomicChange(row,matches[0]!)).length>1){
      const related=[previous,...matches];for(const r of matches)ambiguous.add(r);
      conflicts.push({cutoff,instrumentSha256:previous.originalInstrumentSha256,sourceIds:related.map(r=>r.changeId),sources:related,reason:'The two cutoffs have ambiguous signed identities. Open the dated instruments to reconcile their relationship.'});
    }else{
      const next=matches[0]??null;if(next)claimed.add(next);movements.push(movement(previous,next));
    }
  }
  for(const row of after)if(!claimed.has(row)&&!ambiguous.has(row))movements.push(movement(null,row));
  return {movements:movements.sort((a,b)=>a.key.localeCompare(b.key)),conflicts};
}
async function side(c:PoolClient,ctx:RequestContext,job:V,cutoff:string,history:Assignments,fallback:V){
  const assigned=history.at(-1),e=assigned?.event??fallback;
  if(assigned&&!factVisibility(ctx,assigned.source))return null;
  const saved=assigned?(await priceHistory(c,job,cutoff,history)).at(-1):undefined,summary=saved?bridgeVisibility(ctx,saved).summary:null;
  const savedEdition=summary?{...summary,createdAt:saved!.event.createdAt,apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/price-bridges/'+cutoff+'/revisions/'+summary.revision}:null;
  if(e.base.signedDate>cutoff){
    return {view:{cutoff,basis:'before_contract',assignment:null,base:null,openingCents:null,changeTotalCents:null,closingCents:null,saved:savedEdition},changes:[] as V[],conflicts:[] as V[],
      claimScope:'available',jobScope:'available'};
  }
  const preview=await currentPricePreview(c,ctx,job,cutoff,e),complete=!preview.conflicts.length;
  return {view:{cutoff,basis:assigned?'assigned':'same_contract',assignment:bridgePin(e),base:e.base,openingCents:preview.openingCents,
    changeTotalCents:complete?preview.changeTotalCents:null,closingCents:complete?preview.closingCents:null,saved:savedEdition},changes:preview.changes,
    conflicts:preview.conflicts.map(r=>({...r,cutoff})),claimScope:preview.claimScope,jobScope:preview.jobScope};
}
export function registerPriceEffectiveDates(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/price-bridges/:cutoff/effective-dates',{preHandler:guard},async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),toDate=accountingCutoff(p.cutoff),q=req.query as V;exact(q,['fromDate']);const fromDate=accountingCutoff(q.fromDate);
    if(fromDate>=toDate)return bad('Choose an earlier comparison date before the selected cutoff.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);const {maps}=await jobWorkpaperMaps(c,jobId);
      const toHistory=await assignmentHistory(c,job,toDate,maps),latest=toHistory.at(-1),outer={jobId,fromDate,toDate,financialEffect:'none'};
      if(!latest)return {...outer,comparison:null,reason:'assignment_needed'};
      if(!factVisibility(now,latest.source))return {...outer,comparison:null,reason:'restricted_basis'};
      const fromHistory=await assignmentHistory(c,job,fromDate,maps),from=await side(c,now,job,fromDate,fromHistory,latest.event),to=await side(c,now,job,toDate,toHistory,latest.event);
      if(!from||!to)return {...outer,comparison:null,reason:'restricted_basis'};
      const pairs=pairMovements(from.changes,to.changes,toDate),conflicts=[...from.conflicts,...to.conflicts,...pairs.conflicts],ambiguous=!!conflicts.length;
      const data={from:from.view,to:to.view,movements:pairs.movements,openingDeltaCents:datedDelta(from.view.openingCents,to.view.openingCents),
        changeDeltaCents:ambiguous?null:datedDelta(from.view.changeTotalCents,to.view.changeTotalCents),closingDeltaCents:ambiguous?null:datedDelta(from.view.closingCents,to.view.closingCents),
        claimScope:from.claimScope==='available'&&to.claimScope==='available'?'available':'restricted',jobScope:from.jobScope==='available'&&to.jobScope==='available'?'available':'restricted',conflicts};
      return {...outer,comparison:{...data,sha256:proposalHash(data)}};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
