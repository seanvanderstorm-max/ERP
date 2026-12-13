import {createHash,randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,sha,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {getRecord} from '../records/repository.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {collectionRead} from './case-access.js';
import {collectionCashAt} from './collection-cash-as-of.js';
import {collectionMember,noRecord} from './collection-job-journal.js';
import {handoffCases,type HandoffSections} from './collections-handoff-cases.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceDay} from './mortgage-endorsements.js';

const flags={billing:'billing:read',claims:'claims:read',cash:'cash:read',documents:'documents:read'} as const;
const keys=Object.keys(flags) as (keyof HandoffSections)[];
async function handoffAccess(c:PoolClient,ctx:RequestContext,jobId:string,exporting:boolean){
  const required=['jobs:read',collectionRead,...(exporting?['claim-collections:export']:[])],now=await collectionMember(c,ctx,required,exporting);
  const job=await getRecord(c,now,'jobs',jobId) as V;for(const g of required)requireGrant(now,g,job.branchId);
  const sql=exporting?'SELECT id FROM roof_ops.lock_billing_branch($1)':'SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL';
  if(!(await c.query(sql,[job.branchId])).rowCount)return noRecord();return {now,job};
}
function sectionsFor(p:V,now:RequestContext,branchId:string){
  const s={billing:false,claims:false,cash:false,documents:false};
  for(const k of keys){
    if(p[k]!==undefined&&!['omit','include'].includes(p[k]))return bad('Choose which collections sections to include.');
    s[k]=p[k]==='include'||p[k]===undefined&&now.grants.includes(flags[k]);
    if(s[k])requireGrant(now,flags[k],branchId);
  }
  if(!s.billing){if(p.cash==='include')return bad('The cash section also requires the billing section.');s.cash=false;}
  if(!s.billing&&!s.claims)throw new ApiError('FORBIDDEN',403,'Choose at least one permitted billing or claims section.');
  return s;
}
export function registerCollectionsHandoff(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const base='/v1/jobs/:jobId/collections-handoff';
  for(const exporting of [false,true])app.route({method:exporting?'POST':'GET',url:base+(exporting?'/export':''),preHandler:guard,handler:async(req,reply)=>{
    if(exporting)exact(req.query as V,[]);
    const p=(exporting?req.body:req.query) as V;exact(p,['asOfDate',...keys,...(exporting?['expectedSha256']:[])],exporting?['asOfDate','expectedSha256']:[]);
    if(exporting&&!sha(p.expectedSha256))return bad('Review the selected report before downloading.');
    const ctx=context(req),jobId=id((req.params as V).jobId),today=calendarDay(new Date().toISOString(),checklistZone),asOfDate=p.asOfDate===undefined?today:sourceDay(p.asOfDate);
    if(asOfDate>today)return bad('Choose a business date through today.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await handoffAccess(c,ctx,jobId,exporting),sections=sectionsFor(p,now,job.branchId);
      const selected={...now,grants:now.grants.filter(g=>!keys.some(k=>!sections[k]&&flags[k]===g))};
      const {cases,observedFunds,observedFundSources}=await handoffCases(c,selected,job,asOfDate,sections);
      const cash=sections.cash?await collectionCashAt(c,selected,job,asOfDate):null;
      const facts={format:'roofus-collections-handoff-v1',jobId,branchId:job.branchId,asOfDate,timeZone:checklistZone,basis:'recorded_by_day',sections,cases,observedFunds,observedFundSources,cash,financialEffect:'none'};
      const report={...facts,sha256:proposalHash(facts)};
      if(!exporting)return {report,canExport:now.grants.includes('claim-collections:export')};
      if(report.sha256!==p.expectedSha256)throw new ApiError('COLLECTION_HANDOFF_CHANGED',409,'The selected evidence changed. Review the dated handoff again.');
      const bytes=Buffer.from(stableJSON(report)+'\n','utf8'),contentSha=createHash('sha256').update(bytes).digest('hex'),exportId=randomUUID();
      await c.query('INSERT INTO roof_ops.collection_handoff_export_audit(tenant_id,entity_id,branch_id,job_id,export_id,member_id,as_of_date,sections,case_count,snapshot_sha256,content_sha256,byte_length) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [now.tenantId,now.entityId,job.branchId,jobId,exportId,now.subject,asOfDate,sections,cases.length,report.sha256,contentSha,bytes.length]);
      return {bytes,contentSha,exportId};
    },exporting?'repeatable-read':true);
    reply.header('Cache-Control','private, no-store');if(!result.bytes)return reply.send({report:result.report,canExport:result.canExport});
    return reply.type('application/json').header('Content-Disposition','attachment; filename="roofus-collections-'+jobId+'-'+asOfDate+'.json"')
      .header('X-Content-Type-Options','nosniff').header('X-Content-SHA256',result.contentSha).header('X-Export-ID',result.exportId).send(result.bytes);
  }});
}
