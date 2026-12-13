import {requireGrant} from '../auth/context.js';
import {authorizeJob} from '../documents/service.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {actions as catalog} from './catalog.js';
import {linePin} from './lines.js';
import {bad,date,edition,field,plus,table,txDay,wording,type Env,type Rule,type V} from './model.js';

async function sourceStatus(env:Env,kind:string,pin:V){
  const source=catalog.map(rule=>rule.sources).find(s=>s?.kind===kind);
  if(!source)return null;
  for(const grant of source.grants)requireGrant(env.ctx,grant);
  await authorizeJob(env.c,env.ctx,pin.jobId,'jobs:read');
  const current=await source.get(env,pin.jobId,pin.id);
  const original={id:pin.id,jobId:pin.jobId,versionId:pin.versionId,sha256:pin.sha256,basisSha256:pin.basisSha256};
  if(!current)return {code:'source_unavailable',kind,original,current:null};
  return current.pin.sha256!==original.sha256||current.pin.versionId!==original.versionId||current.pin.basisSha256!==original.basisSha256?
    {code:'source_changed',kind,original,current:current.pin}:null;
}
export function datedIssues(dueOn:string,lastReviewedOn:string|undefined,asOfOn:string,staleDays:number){
  const issues:V[]=[];
  if(dueOn<asOfOn)issues.push({code:'past_due',dueOn});
  if(lastReviewedOn&&plus(lastReviewedOn,staleDays)<=asOfOn)issues.push({code:'stale_input',lastReviewedOn,staleDays});
  return issues;
}
async function reviewedDates(env:Env){
  const head=env.history.at(-1)!,latest=new Map<string,string>();
  // The authenticated history has already verified every parent edition. An
  // unchanged scenario copy does not independently recheck any underlying input.
  const rows=(await env.c.query(`WITH RECURSIVE lineage(plan_id,through,depth) AS (
    SELECT $1::uuid,$2::int,0 UNION ALL
    SELECT (r.event#>>'{result,parent,id}')::uuid,(r.event#>>'{result,parent,revision}')::int,l.depth+1
    FROM lineage l JOIN `+table+` r ON r.plan_id=l.plan_id AND r.revision=1 WHERE r.event#>>'{result,parent,id}' IS NOT NULL
  ) SELECT e.event->>'createdAt' AS recorded, value->>'id' AS id
    FROM lineage l JOIN `+table+` e ON e.plan_id=l.plan_id AND e.revision<=l.through
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e.event#>'{result,changes}','[]'::jsonb) ||
      COALESCE(e.event#>'{result,outstandingCarried}','[]'::jsonb)) source(value)
    ORDER BY l.depth DESC,e.revision`,[head.planId,head.revision])).rows;
  for(const row of rows)latest.set(row.id,calendarDay(row.recorded,'America/Chicago'));
  return latest;
}
export const actions:Rule[]=[{
  phase:'P9X',action:'review_forecast_exceptions',title:'Review stale inputs and exceptions',
  fields:[field('asOfOn','Aging date','date'),field('staleDays','Days before an input is stale','integer'),field('reason','Exception review note','textarea')],
  async execute(env,d){
    const asOfOn=date(d.asOfOn),staleDays=Number(d.staleDays),reviewedOn=txDay();
    if(asOfOn>reviewedOn||!/^\d{1,3}$/.test(String(d.staleDays))||staleDays<1||staleDays>365)
      return bad('Choose a completed aging date and a stale-input interval of 1 to 365 days.');
    const rows:V[]=[],memo=new Map<string,Promise<V|null>>(),latest=await reviewedDates(env);
    for(const line of env.plan!.lines){
      const issues=datedIssues(line.date,latest.get(line.id),asOfOn,staleDays);
      for(const [kind,pin] of [[line.sourceKind,line.source],['promise',line.promise]] as [string,V|undefined][]){
        if(!pin?.jobId||!pin.basisSha256)continue;
        const key=kind+':'+pin.basisSha256;
        if(!memo.has(key))memo.set(key,sourceStatus(env,kind,pin));
        const changed=await memo.get(key);if(changed)issues.push(changed);
      }
      const docs=new Map<string,V>();
      for(const proof of [line.evidence,line.source?.evidence,line.hold?.evidence])if(proof)docs.set(proof.versionId,proof);
      for(const doc of docs.values()){
        await authorizeJob(env.c,env.ctx,doc.jobId,'documents:read');
        const current=(await env.c.query(`SELECT v.id,v.sha256,v.scan_state,d.retired_at FROM roof_ops.document d
          JOIN roof_ops.document_version v ON (v.tenant_id,v.entity_id,v.document_id,v.number)=(d.tenant_id,d.entity_id,d.id,d.revision)
          WHERE d.id=$1 AND d.job_id=$2`,[doc.documentId,doc.jobId])).rows[0];
        if(!current||current.retired_at||current.scan_state!=='clean'||current.id!==doc.versionId||current.sha256!==doc.sha256)
          issues.push({code:'statement_changed',original:doc,current:current&&!current.retired_at?{versionId:current.id,sha256:current.sha256}:null});
      }
      if(issues.length)rows.push({line:linePin(line),label:line.label,dueOn:line.date,amountCents:line.amountCents,issues});
    }
    return {data:{asOfOn,staleDays,reason:wording(d.reason,1500,'an exception review note')},result:{asOfOn,reviewedOn,staleDays,rows,
      source:edition(env.history.at(-1)!),scannedCount:env.plan!.lines.length,affectedCount:rows.length}};
  }
}];
