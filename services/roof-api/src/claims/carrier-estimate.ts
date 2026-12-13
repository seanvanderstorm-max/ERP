import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {claimMember,claimRetained,scopedClaim} from './service.js';
import {cashValueBridge,statementAmounts,statementFacts} from './carrier-statement.js';
import {measurementDetail,measurementField,measurementOptions,requireNewMeasurementAccess,verifyMeasurementLinks,type MeasurementEvidence} from './roof-measurements.js';
import {checkSourceLocations,locationField,scopeLineKey} from './scope-location.js';

type V=Record<string,any>;
type Line={
  code:string;description:string;amountCents:string;quantity?:string;unit?:string;unitRateUsd?:string;rateUnit?:string;
  measuredQuantity?:string;measuredUnit?:string;purchaseQuantity?:string;purchaseUnit?:string;wasteBasis?:string;sourceLocator?:string;
  measurementEvidence?:MeasurementEvidence;scopeStatus?:'included'|'excluded';scopeReason?:string;roofLocation?:string;
  taxCents?:string;taxBasisCents?:string;taxBasis?:string;
  recoverableDepreciationCents?:string;nonrecoverableDepreciationCents?:string;rcvCents?:string;statedAcvCents?:string;
};
const scopeUnits=new Set(['SQ','SF','LF','EA','HR','DAY','LB','GAL','ROLL','BDL','BOX','SET']);
const requiredLineFields=['code','description','amountCents'];
const sourceTypes={
  carrier_estimate:{table:'roof_ops.claim_carrier_estimate',path:'carrier-estimate',fields:['estimateDate','lines']},
  contractor_scope:{table:'roof_ops.claim_contractor_scope',path:'contractor-scope',fields:['estimateDate','lines']},
  carrier_statement:{table:'roof_ops.claim_carrier_statement',path:'carrier-statement',fields:['statementDate',...statementAmounts]}
};
type SourceKind=keyof typeof sourceTypes;
// Preserve the original carrier journal's hash format. New scope records identify their authoring side.
const sourceFields=(kind:SourceKind)=>kind==='carrier_estimate'?{}:{sourceKind:kind};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=(kind:SourceKind):never=>{throw new ApiError(kind.toUpperCase()+'_INTEGRITY',503,'Claim source evidence could not be verified.');};
const digest=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);

function text(v:unknown,max:number) {
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f\x7f]/.test(v))return invalid('Enter a valid reference, code and description.');
  return v.trim();
}
function canonicalDecimal(value:string){
  const [whole,fraction='']=value.split('.');
  const trimmed=fraction.replace(/0+$/,'');
  return trimmed?whole+'.'+trimmed:whole!;
}
type QuantityFields=['quantity','unit']|['measuredQuantity','measuredUnit']|['purchaseQuantity','purchaseUnit'];
function observedQuantity(line:V,[quantityField,unitField]:QuantityFields) {
  if(!Object.hasOwn(line,quantityField)&&!Object.hasOwn(line,unitField))return {};
  const quantity=line[quantityField],unit=line[unitField];
  if(typeof quantity!=='string'||!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(quantity))
    return invalid('Enter a positive quantity with up to nine whole digits and three decimal places.');
  const canonical=canonicalDecimal(quantity);
  if(canonical==='0')return invalid('The observed quantity must be greater than zero.');
  if(typeof unit!=='string'||!scopeUnits.has(unit))return invalid('Choose a supported unit for the observed quantity.');
  return {[quantityField]:canonical,[unitField]:unit};
}
function optionalLineNote(line:V,key:'wasteBasis'|'sourceLocator'|'scopeReason'|'taxBasis',label:string) {
  if(!Object.hasOwn(line,key))return {};
  const value=line[key];
  if(typeof value!=='string'||!value.trim()||value.trim().length>200||/\p{Cc}/u.test(value))
    return invalid('Enter '+label+' in 1 to 200 characters without control characters.');
  return {[key]:value.trim()};
}
const statedAmounts=['taxCents','taxBasisCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','rcvCents','statedAcvCents'] as const;
function lineAmounts(line:V){
  const entered:Partial<Pick<Line,typeof statedAmounts[number]>>={};
  for(const name of statedAmounts){
    if(!Object.hasOwn(line,name))continue;
    const value=line[name];
    if(typeof value!=='string'||!/^(0|[1-9]\d{0,14})$/.test(value))return invalid('Enter source amounts in nonnegative whole cents, up to 15 digits.');
    entered[name]=value;
  }
  return entered;
}
function statedInclusion(line:V){
  if(!Object.hasOwn(line,'scopeStatus')&&!Object.hasOwn(line,'scopeReason'))return {};
  if(!['included','excluded'].includes(line.scopeStatus)||!Object.hasOwn(line,'scopeReason'))
    return invalid('Choose included or excluded and give the reason stated in the source.');
  return {scopeStatus:line.scopeStatus,...optionalLineNote(line,'scopeReason','the source’s reason for inclusion or exclusion')};
}
function statedRate(line:V):Pick<Line,'unitRateUsd'|'rateUnit'> {
  if(!Object.hasOwn(line,'unitRateUsd')&&!Object.hasOwn(line,'rateUnit'))return {};
  const {unitRateUsd,rateUnit}=line;
  if(typeof unitRateUsd!=='string'||!/^(?:0|[1-9]\d{0,10})(?:\.\d{1,4})?$/.test(unitRateUsd))
    return invalid('Enter a nonnegative USD unit rate with up to eleven whole digits and four decimal places.');
  if(typeof rateUnit!=='string'||!scopeUnits.has(rateUnit))return invalid('Choose a supported unit for the stated rate.');
  return {unitRateUsd:canonicalDecimal(unitRateUsd),rateUnit};
}
function facts(kind:SourceKind,v:V):{date:string;entered:V;derived:V} {
  const sourceReference=text(v.sourceReference,200),date=kind==='carrier_statement'?v.statementDate:v.estimateDate;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<'0001-01-01'||
    !Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||
    date>new Date().toISOString().slice(0,10))return invalid('Use a valid source date through today.');
  if(kind==='carrier_statement'){
    const {amounts,arithmeticCheck}=statementFacts(v);
    return {date,entered:{sourceReference,statementDate:date,...amounts},derived:{arithmeticCheck}};
  }
  if(!Array.isArray(v.lines)||v.lines.length===0||v.lines.length>200)return invalid('Enter 1 to 200 estimate lines.');
  const lines:Line[]=v.lines.map((line:V)=>{
    exact(line,[...requiredLineFields,'quantity','unit','unitRateUsd','rateUnit','measuredQuantity','measuredUnit',
      'purchaseQuantity','purchaseUnit','wasteBasis','sourceLocator','measurementEvidence','scopeStatus','scopeReason',...statedAmounts,'taxBasis','roofLocation'],requiredLineFields);
    const code=text(line.code,40).toUpperCase(),description=text(line.description,400);
    if(typeof line.amountCents!=='string'||!/^(0|[1-9]\d{0,14})$/.test(line.amountCents))return invalid('Enter a nonnegative line amount in whole cents.');
    return {code,description,amountCents:line.amountCents,...observedQuantity(line,['quantity','unit']),...statedRate(line),
      ...observedQuantity(line,['measuredQuantity','measuredUnit']),...observedQuantity(line,['purchaseQuantity','purchaseUnit']),
      ...optionalLineNote(line,'wasteBasis','the source’s waste wording'),...optionalLineNote(line,'sourceLocator','the worksheet page or section reference'),
      ...measurementField(line),...statedInclusion(line),...lineAmounts(line),...optionalLineNote(line,'taxBasis','the source’s tax basis'),...locationField(line)};
  });
  checkSourceLocations(lines);
  return {date,entered:{sourceReference,estimateDate:date,lines},derived:{subtotalCents:subtotal(lines)}};
}
const subtotal=(lines:Line[])=>String(lines.reduce((sum,l)=>sum+BigInt(l.amountCents),0n));
const select=(kind:SourceKind)=>`SELECT e.*,v.record_id AS pinned_claim,v.snapshot AS pinned_snapshot,v.snapshot_sha256 AS pinned_sha
  FROM ${sourceTypes[kind].table} e JOIN roof_ops.insurance_claim_version v
    ON (v.tenant_id,v.entity_id,v.id)=(e.tenant_id,e.entity_id,e.claim_version_id)`;

async function eventFrom(c:PoolClient,kind:SourceKind,r:V):Promise<V> {
  const e=r.event,p=r.pinned_snapshot;
  if(proposalHash(e)!==r.event_sha256||e.id!==r.id||e.actor!==r.actor||e.revision!==r.revision||
    e.previousSha256!==r.previous_sha256||e.claimId!==r.claim_id||e.branchId!==r.branch_id||e.jobId!==r.job_id||
    e.claimVersionId!==r.claim_version_id||e.claimSha256!==r.pinned_sha||r.pinned_claim!==e.claimId||
    proposalHash(p)!==r.pinned_sha||p.id!==e.claimId||p.jobId!==e.jobId||p.branchId!==e.branchId||
    e.sourceKind!==sourceFields(kind).sourceKind) return corrupt(kind);
  try{
    const canonical=facts(kind,e),command={...sourceFields(kind),claimId:e.claimId,claimSha256:e.claimSha256,
      expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...canonical.entered};
    for(const [k,value] of Object.entries({...canonical.entered,...canonical.derived}))if(proposalHash(value)!==proposalHash(e[k]))return corrupt(kind);
    if(canonical.date<p.data.lossDate||proposalHash(command)!==r.request_sha256)return corrupt(kind);
  }catch{return corrupt(kind);}
  await verifyMeasurementLinks(c,e.jobId,e.branchId,e.lines,true);
  return {...e,sha256:r.event_sha256};
}

export async function estimateSourceManifest(c:PoolClient,branches:readonly string[],kind:SourceKind){
  const {rows}=await c.query(select(kind)+' WHERE e.branch_id=ANY($1::uuid[]) ORDER BY e.claim_id,e.revision',[branches]);
  const heads=new Map<string,V>();
  const manifest=[];
  for(const r of rows){
    const e=await eventFrom(c,kind,r),prior=heads.get(e.claimId);
    if(e.revision!==(prior?.revision??0)+1||e.previousSha256!==(prior?.sha256??null))return corrupt(kind);
    heads.set(e.claimId,e);
    manifest.push({event:e,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return manifest;
}
export function claimId(request:FastifyRequest) {
  const id=(request.params as {id:string}).id;
  if(!uuidPattern.test(id))return invalid('Select a valid claim.');
  return id.toLowerCase();
}
export async function estimateSource(c:PoolClient,id:string,kind:SourceKind,revision?:number) {
  const {rows}=revision===undefined?await c.query(select(kind)+' WHERE e.claim_id=$1 ORDER BY e.revision DESC LIMIT 1',[id]):
    await c.query(select(kind)+' WHERE e.claim_id=$1 AND e.revision=$2',[id,revision]);
  return rows.length?eventFrom(c,kind,rows[0]):null;
}
export async function statementPage(c:PoolClient,claim:string,before:number|null,limit:number){
  const {rows}=await c.query(select('carrier_statement')+' WHERE e.claim_id=$1 AND ($2::int IS NULL OR e.revision<$2) ORDER BY e.revision DESC LIMIT $3',[claim,before,limit]);
  const items:V[]=[];for(const row of rows)items.push(await eventFrom(c,'carrier_statement',row));return items;
}

function registerSource(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,kind:SourceKind) {
  const path='/v1/claims/:id/'+sourceTypes[kind].path,opts={preHandler:guard};
  if(kind!=='carrier_statement')app.get(path+'/compare-revisions',opts,async(request,reply)=>{
    const id=claimId(request),q=request.query as V,ctx=context(request);
    exact(q,['fromRevision','toRevision']);
    if(![q.fromRevision,q.toRevision].every(value=>typeof value==='string'&&/^[1-9]\d{0,9}$/.test(value)&&Number(value)<=2147483647)||
      Number(q.fromRevision)>=Number(q.toRevision))return invalid('Select an earlier and a later source revision.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false),{r}=await scopedClaim(c,now,id,'claims:read',false);
      await claimRetained(c,r);
      const from=await estimateSource(c,id,kind,Number(q.fromRevision)),to=await estimateSource(c,id,kind,Number(q.toRevision));
      if(!from||!to)throw new ApiError('NOT_FOUND',404,'A selected source edition was not found.');
      const lines=comparisonLines(from.lines,to.lines).map(row=>{
        const before=row.carrier,after=row.contractor;
        const fields=before&&after?[...new Set([...Object.keys(before),...Object.keys(after)])].sort() as (keyof Line)[]:[];
        const changedFields=fields.filter(field=>stableJSON(before![field])!==stableJSON(after![field]));
        const status=!before?'added':!after?'removed':changedFields.length?'changed':'unchanged';
        return {key:row.code,status,before,after,changedFields};
      });
      return {claimId:id,jobId:r.jobId,branchId:r.branchId,kind,from:sourceReference(from),to:sourceReference(to),
        fromSubtotalCents:from.subtotalCents,toSubtotalCents:to.subtotalCents,
        differenceCents:String(BigInt(to.subtotalCents)-BigInt(from.subtotalCents)),lines,financialEffect:'none'};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const history of [false,true])app.get(path+(history?'/history':''),opts,async(request,reply)=>{
    const id=claimId(request),q=request.query as V;
    if(Object.keys(q).some(k=>!(history&&k==='beforeRevision')))return invalid('Unknown estimate query field.');
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!(/^[1-9]\d{0,9}$/).test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid history cursor.');
    const ctx=context(request),result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false);
      const {r}=await scopedClaim(c,now,id,'claims:read',false);
      const source=await claimRetained(c,r);
      if(history){
        const {rows}=await c.query(select(kind)+' WHERE e.claim_id=$1 AND ($2::int IS NULL OR e.revision<$2) ORDER BY e.revision DESC LIMIT 26',[id,q.beforeRevision??null]);
        const items=[];
        for(const row of rows.slice(0,25))items.push(await eventFrom(c,kind,row));
        return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
      }
      const e=await estimateSource(c,id,kind);
      return {claimId:id,jobId:r.jobId,branchId:r.branchId,claimSha256:source.snapshot_sha256,revision:e?.revision??0,latest:e,financialEffect:'none'};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const id=claimId(request),key=request.headers['idempotency-key'],p=request.body as V;
    if(Object.keys(request.query as V).length||typeof key!=='string'||!(/^[\x21-\x7e]{1,180}$/).test(key))return invalid('A valid Idempotency-Key is required.');
    exact(p,['expectedRevision','expectedSha256','claimSha256','sourceReference',...sourceTypes[kind].fields]);
    if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
      (p.expectedRevision===0?p.expectedSha256!==null:!digest(p.expectedSha256))||!digest(p.claimSha256))return invalid('Use the current claim and estimate revision.');
    const data=facts(kind,p),requestSha=proposalHash({...sourceFields(kind),claimId:id,claimSha256:p.claimSha256,expectedRevision:p.expectedRevision,expectedSha256:p.expectedSha256,...data.entered});
    const ctx=context(request),result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
      const {r,job}=await scopedClaim(c,now,id,'claims:write');
      const source=await claimRetained(c,r);
      const duplicate=(await c.query(select(kind)+' WHERE e.actor=$1 AND e.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate) {
        if(duplicate.request_sha256!==requestSha||duplicate.claim_id!==id)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:await eventFrom(c,kind,duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept estimate changes.');
      const prior=await estimateSource(c,id,kind);
      if(source.snapshot_sha256!==p.claimSha256||(prior?.revision??0)!==p.expectedRevision||(prior?.sha256??null)!==p.expectedSha256)
        throw new ApiError('REVISION_CONFLICT',409,'The claim or estimate changed. Refresh before saving.');
      if(data.date<r.data.lossDate)return invalid('The source date must be on or after the claim loss date.');
      requireNewMeasurementAccess(now,data.entered.lines,prior?.lines);
      await verifyMeasurementLinks(c,r.jobId,r.branchId,data.entered.lines,false);
      const e={...sourceFields(kind),id:randomUUID(),claimId:id,jobId:r.jobId,branchId:r.branchId,claimVersionId:source.id,claimSha256:source.snapshot_sha256,
        revision:p.expectedRevision+1,previousSha256:p.expectedSha256,...data.entered,...data.derived,actor:now.subject,createdAt:new Date().toISOString()};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${sourceTypes[kind].table}(tenant_id,entity_id,claim_id,job_id,branch_id,revision,id,actor,claim_version_id,
        previous_revision,previous_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [now.tenantId,now.entityId,id,r.jobId,r.branchId,e.revision,e.id,e.actor,source.id,prior?.revision??null,p.expectedSha256,e,hash,key,requestSha]);
      return {event:{...e,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}

export function comparisonLines(carrier:Line[],contractor:Line[]){
  const carrierByCode=new Map(carrier.map(line=>[scopeLineKey(line),line]));
  const contractorByCode=new Map(contractor.map(line=>[scopeLineKey(line),line]));
  const codes=new Set([...carrierByCode.keys(),...contractorByCode.keys()]);
  return [...codes].sort().map(code=>{
    const carrier=carrierByCode.get(code)??null,contractor=contractorByCode.get(code)??null;
    const status=carrier&&contractor?'matched':carrier?'carrier_only':'contractor_only';
    const source=carrier??contractor!;
    return {code,...(source.roofLocation?{sourceCode:source.code,roofLocation:source.roofLocation}:{}),
      status,carrier,contractor,differenceCents:String(BigInt(contractor?.amountCents??'0')-BigInt(carrier?.amountCents??'0'))};
  });
}
const comparisonGroups=[
  ['quantity',['quantity','unit']],['unit_rate',['unitRateUsd','rateUnit']],
  ['measured_quantity',['measuredQuantity','measuredUnit']],['purchase_quantity',['purchaseQuantity','purchaseUnit']],
  ['waste_basis',['wasteBasis']],['inclusion',['scopeStatus','scopeReason']],['tax',['taxCents','taxBasisCents','taxBasis']],
  ['depreciation',['recoverableDepreciationCents','nonrecoverableDepreciationCents']],['cash_value',['rcvCents','statedAcvCents']]
] as const;
function comparable(value:string|undefined){return value?.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();}
export function sourceReviewReasons(row:ReturnType<typeof comparisonLines>[number]){
  const reasons:string[]=[],{carrier,contractor}=row;
  if(!carrier||!contractor)reasons.push('source_only');
  if(row.differenceCents!=='0')reasons.push('amount');
  if(carrier&&contractor){
    for(const [reason,fields] of comparisonGroups){
      if(fields.some(field=>comparable(carrier[field])!==comparable(contractor[field])))reasons.push(reason);
    }
  }
  return reasons;
}
function thousandths(quantity:string){
  const [whole,fraction='']=quantity.split('.');
  return BigInt(whole!)*1000n+BigInt(fraction.padEnd(3,'0'));
}
function sameUnitVariance(carrier:Line|null,contractor:Line|null){
  if(!carrier?.quantity||!contractor?.quantity||!carrier.unit||carrier.unit!==contractor.unit)return null;
  const delta=thousandths(contractor.quantity)-thousandths(carrier.quantity);
  const magnitude=delta<0n?-delta:delta;
  const fraction=(magnitude%1000n).toString().padStart(3,'0').replace(/0+$/,'');
  const quantity=(delta<0n?'-':'')+(magnitude/1000n).toString()+(fraction?'.'+fraction:'');
  return {quantity,unit:carrier.unit};
}
export function sourceReference(event:V|null){
  if(!event)return null;
  const {id,revision,sha256,sourceReference,estimateDate}=event;
  return {id,revision,sha256,sourceReference,estimateDate};
}
export function registerEstimateSources(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext) {
  registerSource(app,pool,guard,context,'carrier_estimate');
  registerSource(app,pool,guard,context,'contractor_scope');
  registerSource(app,pool,guard,context,'carrier_statement');
  for(const details of [false,true])app.get('/v1/claims/:id/roof-measurements'+(details?'/:versionId':''),{preHandler:guard},async(request,reply)=>{
    const id=claimId(request),ctx=context(request);
    const options=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false);
      const {r,job}=await scopedClaim(c,now,id,'claims:read',false);
      await claimRetained(c,r);
      if(details){
        exact(request.query as V,[]);
        return measurementDetail(c,now,job,(request.params as {versionId:string}).versionId);
      }
      return measurementOptions(c,now,job,request.query as V);
    },true);
    return reply.header('Cache-Control','private, no-store').send(options);
  });
  app.get('/v1/claims/:id/scope-comparison',{preHandler:guard},async(request,reply)=>{
    if(Object.keys(request.query as V).length)return invalid('Unknown comparison query field.');
    const id=claimId(request),ctx=context(request);
    const comparison=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false);
      const {r}=await scopedClaim(c,now,id,'claims:read',false);
      const source=await claimRetained(c,r);
      const carrier=await estimateSource(c,id,'carrier_estimate'),contractor=await estimateSource(c,id,'contractor_scope');
      return {claimId:id,jobId:r.jobId,branchId:r.branchId,claimSha256:source.snapshot_sha256,
        carrier:sourceReference(carrier),contractor:sourceReference(contractor),
        carrierSubtotalCents:carrier?.subtotalCents??null,contractorSubtotalCents:contractor?.subtotalCents??null,
        differenceCents:carrier&&contractor?String(BigInt(contractor.subtotalCents)-BigInt(carrier.subtotalCents)):null,
        lines:carrier&&contractor?comparisonLines(carrier.lines,contractor.lines).map(row=>({
          ...row,reviewReasons:sourceReviewReasons(row),quantityVariance:sameUnitVariance(row.carrier,row.contractor),
          cashValueCheck:{carrier:row.carrier?cashValueBridge(row.carrier):null,contractor:row.contractor?cashValueBridge(row.contractor):null}
        })):[],financialEffect:'none'};
    },true);
    return reply.header('Cache-Control','private, no-store').send(comparison);
  });
}
