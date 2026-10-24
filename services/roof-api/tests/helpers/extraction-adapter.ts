import type {Pool} from 'pg';
import {withScope} from '../../src/db/scope.js';
import type {RequestContext} from '../../src/auth/context.js';
import {mapRow} from '../../src/records/repository.js';
import {proposalHash} from '../../src/proposals/presentation.js';
import {identityFor,type ExtractionAdapter,type ExtractionIdentity,type V,extractionContract} from '../../src/extraction/contract.js';
import {corpus,fixtureHash,fixtureObservation} from './extraction-corpus.js';
// Explicit test collaborator: replay labelled fixture observations by exact byte hash.
// It performs no vision/OCR/extraction and is never injected into preview/production.
export function syntheticExtractionAdapter(pool:Pool,ctx:RequestContext,options:{afterEffect?:()=>Promise<void>;transform?:(output:V)=>V}={}):ExtractionAdapter{
 const d={id:'offline-fixture-replay',version:'1',synthetic:true,formats:['image/png']};
 const envelope=(p:ExtractionIdentity,status:string,reason:string,candidate:V|null=null)=>({schema:extractionContract.schema,identity:p.identity,sourceSha256:p.sourceSha256,inputSha256:p.inputSha256,providerId:d.id,providerVersion:d.version,synthetic:true,status,reason,candidate});
 async function fixture(sha:string){return (await corpus()).cases.find((c:V)=>fixtureHash(c.id)===sha);}
 async function effect(p:ExtractionIdentity,create?:V){p={identity:p.identity,sourceSha256:p.sourceSha256,inputSha256:p.inputSha256};return withScope(pool,ctx,async c=>{
  const marker=(await c.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];if(![['roof_phase2a_test','roof_phase2a_synthetic'],['roof_phase2a_restore','roof_phase2a_synthetic_restore']].some(([n,m])=>marker.name===n&&marker.marker===m))throw Error('Offline adapter refuses non-fixture database');
  const tasks=(await c.query('SELECT * FROM roof_ops.extraction_task WHERE input_sha256=$1 AND source_sha256=$2',[p.inputSha256,p.sourceSha256])).rows,t=tasks.find(t=>identityFor(mapRow(t)).identity===p.identity);if(!t)throw Error('Unknown scoped fixture identity');
  if(create)await c.query('INSERT INTO roof_ops.synthetic_extraction_effect(tenant_id,entity_id,identity,task_id,request_hash,output) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[ctx.tenantId,ctx.entityId,p.identity,t.id,proposalHash(p),create]);const row=(await c.query('SELECT * FROM roof_ops.synthetic_extraction_effect WHERE identity=$1',[p.identity])).rows[0];if(row&&row.request_hash!==proposalHash(p))throw Error('Fixture identity reused with different input');return row?.output??null;
 });}
 return {descriptor:d,inspect:async source=>{const f=await fixture(source.sha256);if(!f)throw Error('Unknown synthetic byte fixture');const page={width:64,height:48,unit:'px',pixelWidth:64,pixelHeight:48};return {sourceSha256:source.sha256,encrypted:f.id==='encrypted-source',pages:f.id==='excessive-pages'?Array(11).fill(page):[{...page,...(f.id==='pixel-bomb'?{pixelWidth:12000,pixelHeight:12000}:{})}]};},submit:async p=>{const f=await fixture(p.sourceSha256);if(!f)throw Error('No fixture response');let output:V=f.expected==='candidate'?envelope(p,'candidate','Synthetic offline replay; real extraction accuracy not established',await fixtureObservation(f.id)):envelope(p,'rejected',f.reason);output=options.transform?.(output)??output;const saved=await effect(p,output);await options.afterEffect?.();return saved;},lookup:async p=>(await effect(p))??envelope(p,'absent','No effect exists for this exact fixture identity'),cancel:async()=>{}};
}
