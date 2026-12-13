import {createHash,randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {heldCheckManifest} from '../claim-collections/held-checks.js';
import {heldReturnPreservation} from '../claim-collections/held-check-returns.js';
import {instrumentStatusMap,mortgageHandoff} from '../claim-collections/mortgage-case.js';
import {depreciationHistory} from '../claim-collections/depreciation-file.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {supplementRetained,supplementSource} from '../supplements/service.js';
import {worksheetLinksManifest} from '../supplements/worksheet-links.js';
import {claimId,comparisonLines,estimateSource,sourceReference} from './carrier-estimate.js';
import {claimMember,claimRetained,scopedClaim} from './service.js';
import {worksheetEvent,worksheetSuperseded} from './variance-worksheet.js';
import {handoffWorkflows} from './handoff-workflow.js';
import {authorityReconciliation} from './amendment-authority-reconciliation.js';

type V=Record<string,any>;
type ActiveLine={code:string;amountCents:string;linkId:string;linkRevision:number;worksheetRevision:number;worksheetSha256:string};
const totals=(items:V[],field:string)=>items.length?String(items.reduce((sum,item)=>sum+BigInt(item[field]),0n)):null;
const invalid=():never=>{throw new ApiError('INVALID_REQUEST',400,'A valid handoff preview checksum is required.');};

async function supplementSummary(c:PoolClient,claim:V,claimVersion:V,job:V){
  const {rows}=await c.query('SELECT * FROM roof_ops.insurance_supplement WHERE claim_id=$1 AND branch_id=$2 ORDER BY id',[claim.id,claim.branchId]);
  const records=new Map<string,V>(),versions=new Map<string,V>();
  for(const raw of rows){
    const s=mapRow(raw) as V;
    await supplementSource(c,s,claim);versions.set(s.id,await supplementRetained(c,s));
    records.set(s.id,s);
  }
  const journal=await worksheetLinksManifest(c,[claim.branchId],records,claim.id);
  const workflows=await handoffWorkflows(c,claim,claimVersion,job,records,versions,journal);
  const reversed=new Set(journal.worksheetReversals.map(r=>r.event.linkId));
  const linkHistories=new Map<string,{links:string[];corrections:string[];activeLines:ActiveLine[]}>();
  for(const s of records.values())linkHistories.set(s.id,{links:[],corrections:[],activeLines:[]});
  for(const {event} of journal.worksheetLinks){
    const history=linkHistories.get(event.supplement.id)!;history.links.push(event.sha256);
    if(!reversed.has(event.id))for(const line of event.lines)history.activeLines.push({code:line.code,amountCents:line.differenceCents,
      linkId:event.id,linkRevision:event.revision,worksheetRevision:event.worksheet.revision,worksheetSha256:event.worksheet.sha256});
  }
  for(const {event} of journal.worksheetReversals)linkHistories.get(event.supplement.id)!.corrections.push(event.sha256);
  const items=[...records.values()].map(s=>{
    const {links,corrections,activeLines}=linkHistories.get(s.id)!;
    return {id:s.id,revision:s.revision,sha256:proposalHash(s),title:s.data.title,status:s.data.status,requestedCents:s.data.requestedCents,
      activeLinkedCents:String(activeLines.reduce((sum,line)=>sum+BigInt(line.amountCents),0n)),activeLines,linkRevision:links.length,
      correctionRevision:corrections.length,journalSha256:proposalHash({links,corrections}),
      ...(workflows.has(s.id)?{workflow:workflows.get(s.id)}:{})};
  });
  return {count:items.length,requestedCents:totals(items,'requestedCents'),activeLinkedCents:totals(items,'activeLinkedCents'),items};
}
async function checkSummary(c:PoolClient,ctx:RequestContext,id:string){
  const events=await heldCheckManifest(c,ctx,id),heads=new Map<string,V>();
  for(const {event} of events)heads.set(event.checkId,event);
  const items=[...heads.values()];
  const instrumentStatuses=await instrumentStatusMap(c,id,items),statuses=Object.values(instrumentStatuses);
  const gross=totals(items,'remainingCents'),disputed=totals(statuses,'disputedCents'),superseded=totals(statuses,'supersededCents');
  const returned=statuses.filter(s=>s.returnedCheck).reduce((sum,s)=>sum+BigInt(s.returnedHeldCents!),0n);
  return {count:items.length,faceCents:totals(items,'faceCents'),releasedCents:totals(items,'releasedCents'),remainingCents:gross,items,
    ...(gross!==null&&disputed!==null&&superseded!==null?{instrumentStatuses,disputedCents:disputed,supersededCents:superseded,
      ...(statuses.some(s=>s.returnedCheck)?{returnedHeldCents:String(returned)}:{}),availableCents:String(BigInt(gross)-BigInt(disputed)-BigInt(superseded)-returned)}:{})};
}
async function capture(c:PoolClient,ctx:RequestContext,id:string,download:boolean){
  const grant=download?'claim-collections:export':'claim-collections:read';
  const now=await claimMember(c,ctx,grant,download);
  requireGrant(now,'supplements:read');requireGrant(now,'claim-collections:read');
  const {r,job}=await scopedClaim(c,now,id,grant,download);
  requireGrant(now,'supplements:read',r.branchId);requireGrant(now,'claim-collections:read',r.branchId);
  const root=await claimRetained(c,r);
  const carrier=await estimateSource(c,id,'carrier_estimate'),contractor=await estimateSource(c,id,'contractor_scope');
  const latest=await worksheetEvent(c,id),stale=await worksheetSuperseded(c,latest);
  const carrierStatement=await estimateSource(c,id,'carrier_statement');
  const supplements=await supplementSummary(c,r,root,job),heldChecks=await checkSummary(c,now,id);
  const mortgageCases=heldChecks.count?await mortgageHandoff(c,id):[];
  const returnEvents=heldChecks.count?(await heldReturnPreservation(c,now,id)).map(r=>r.event):[];
  const depreciation=await depreciationHistory(c,id);
  // Preview and download use the same authorized content to preserve the checksum handshake.
  const authority=['claims:read','contracts:read','contracts:export'].every(g=>now.grants.includes(g))?await authorityReconciliation(c,r,job):null;
  const missingEvidence=[];
  if(!carrier)missingEvidence.push('carrier_estimate');
  if(!contractor)missingEvidence.push('contractor_scope');
  if(!latest)missingEvidence.push('variance_worksheet');
  if(!carrierStatement)missingEvidence.push('carrier_statement');
  if(!supplements.count)missingEvidence.push('supplements');
  if(!heldChecks.count)missingEvidence.push('held_checks');
  const report={format:'roofus-claim-handoff-v1',financialEffect:'none',
    claim:{id,revision:r.revision,versionId:root.id,sha256:root.snapshot_sha256,carrier:r.data.carrier,claimReference:r.data.claimReference,
      lossDate:r.data.lossDate,status:r.data.status},
    job:{id:job.id,revision:job.revision,number:job.number,name:job.name,state:job.state,branchId:job.branchId,customerId:job.customerId,propertyId:job.propertyId},
    comparison:{carrier:sourceReference(carrier),contractor:sourceReference(contractor),carrierSubtotalCents:carrier?.subtotalCents??null,
      contractorSubtotalCents:contractor?.subtotalCents??null,differenceCents:carrier&&contractor?String(BigInt(contractor.subtotalCents)-BigInt(carrier.subtotalCents)):null,
      lines:carrier&&contractor?comparisonLines(carrier.lines,contractor.lines):[]},
    worksheet:{status:stale?'superseded':latest?.status??'missing',latest},carrierStatement,supplements,heldChecks,missingEvidence,
    ...(authority&&(authority.amendments.length||authority.carrierSources.some(s=>s.determination))?{authorityReconciliation:authority}:{}),...(mortgageCases.length?{mortgageCases}:{}),
    ...(returnEvents.length?{heldCheckReturns:returnEvents}:{}),...(depreciation.file?{depreciationFile:{file:depreciation.file,events:depreciation.events}}:{})};
  const clock=await c.query('SELECT transaction_timestamp() AS captured');
  return {capturedAt:clock.rows[0].captured.toISOString() as string,snapshotSha256:proposalHash(report),report};
}
export function registerClaimHandoff(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/handoff',opts={preHandler:guard};
  app.get(path,opts,async(request,reply)=>{
    if(Object.keys(request.query as V).length)throw new ApiError('INVALID_REQUEST',400,'Unknown handoff query field.');
    const id=claimId(request),ctx=context(request);
    const snapshot=await withScope(pool,ctx,c=>capture(c,ctx,id,false),true);
    return reply.header('Cache-Control','private, no-store').send(snapshot);
  });
  app.post(path+'/export',opts,async(request,reply)=>{
    const id=claimId(request),ctx=context(request),body=request.body as V;
    exact(body,['expectedSha256']);
    if(Object.keys(request.query as V).length||typeof body.expectedSha256!=='string'||!/^[0-9a-f]{64}$/.test(body.expectedSha256))return invalid();
    // Keep authorization, the coherent capture and its durable audit in one transaction.
    const prepare=()=>withScope(pool,ctx,async c=>{
      let snapshot=await capture(c,ctx,id,true);
      if(snapshot.snapshotSha256!==body.expectedSha256&&snapshot.report.authorityReconciliation){
        // A collections reader can hand their narrower preview to a supervisor for the approved download.
        const {authorityReconciliation,...reviewed}=snapshot.report;
        const restrictedSha256=proposalHash(reviewed);
        if(restrictedSha256===body.expectedSha256)snapshot={...snapshot,snapshotSha256:restrictedSha256,report:reviewed};
      }
      if(snapshot.snapshotSha256!==body.expectedSha256)throw new ApiError('HANDOFF_CHANGED',409,'Claim evidence changed. Review a fresh handoff before downloading.');
      const exportId=randomUUID(),bytes=Buffer.from(stableJSON({...snapshot,exportId})+'\n','utf8');
      const sha256=createHash('sha256').update(bytes).digest('hex');
      await c.query(`INSERT INTO roof_ops.claim_handoff_export_audit(tenant_id,entity_id,export_id,member_id,claim_id,branch_id,snapshot_sha256,
        sha256,bytes,captured_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[ctx.tenantId,ctx.entityId,exportId,ctx.subject,id,snapshot.report.job.branchId,
        snapshot.snapshotSha256,sha256,bytes.length,snapshot.capturedAt]);
      return {bytes,sha256,exportId,snapshotSha256:snapshot.snapshotSha256};
    },'repeatable-read');
    // A simultaneous membership or claim change can invalidate a repeatable-read lock acquisition.
    let file;
    for(let attempt=1;;attempt++){
      try{file=await prepare();break;}catch(e){if(attempt>=3||!['40001','40P01'].includes((e as {code:string}).code))throw e;}
    }
    return reply.type('application/json; charset=utf-8').header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition',`attachment; filename="claim-${id}-handoff.json"`).header('X-Content-Sha256',file.sha256)
      .header('X-Snapshot-Sha256',file.snapshotSha256).header('X-Export-Id',file.exportId).send(file.bytes);
  });
}
