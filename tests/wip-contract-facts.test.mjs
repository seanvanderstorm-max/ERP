import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticFact,authenticJobBase,clauseDraft,contractFactPath,jobBasePath,linkedFactToBase,prepareFacts,validBasePin} from '../src/lib/wip-contract-facts.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),priorSha='1'.repeat(64),job={id:id(1),branchId:id(2),customerId:id(3)};
const signed={id:id(4),jobId:job.id,branchId:job.branchId,customerId:job.customerId,revision:2,previousSha256:priorSha,status:'verified',provenance:'observed_external_signature',
  createdAt:'2026-05-05T12:00:00Z',actor:'reviewer',recordedBy:'preparer',customerName:'Office building owner',contractReference:'C-140',convertedJobReference:'JOB-X',
  signer:'C. Owner',signedDate:'2026-05-03',originalAmountCents:'12000000',evidence:{kind:'job_document',documentId:id(5),versionId:id(6),sha256:priorSha},reviewNote:'Compared to signed version'};
const stamp=async e=>({...e,sha256:await handoffReportHash(e)});
function draft(){const d=clauseDraft(null);d.groups.work.lines[0].locator='3.1';d.groups.work.lines[0].wording='Recover deck.\nReplace flashing.';
  d.groups.acceptance.missing=true;d.groups.acceptance.reason='Reviewed pages 1 through 11.';
  d.groups.price.lines[0].locator='Page 4';d.groups.price.lines[0].wording='Lump sum of $120,000.';return d;}
async function fixture(){const base=await stamp(signed),pin={id:base.id,revision:base.revision,sha256:base.sha256,contractReference:base.contractReference,signedDate:base.signedDate,originalAmountCents:base.originalAmountCents,apiPath:jobBasePath(job)+'/revisions/2'};
  const report={canSave:true,base:pin,latest:null,revision:0,sha256:null},cmd=prepareFacts(report,draft());
  const facts=await stamp({id:id(7),jobId:job.id,customerId:job.customerId,branchId:job.branchId,revision:1,previousSha256:null,actor:'controller',createdAt:'2026-05-06T12:00:00Z',
    action:'record_clauses',base:pin,data:{clauses:cmd.clauses,notStated:cmd.notStated,reason:cmd.reason},financialEffect:'none'});return {base,pin,facts,report};}
test('verified signed source and page-specific clauses reopen on the exact job, including genuine omissions',async()=>{
  const {base,pin,facts}=await fixture();assert.ok(await authenticJobBase(base,job));assert.ok(await authenticFact(facts,job));assert.ok(linkedFactToBase(facts,base));
  assert.equal(facts.data.notStated[0].kind,'acceptance');assert.equal(contractFactPath(job),'/v1/jobs/'+job.id+'/wip-workpaper/contract-facts');
  assert.equal(validBasePin({...pin,apiPath:'/v1/jobs/'+id(99)+'/signed-base/revisions/2'},job),false);
  assert.equal(await authenticFact({...facts,data:{...facts.data,clauses:[...facts.data.clauses].reverse()}},job),false);
  assert.equal(linkedFactToBase(facts,{...base,originalAmountCents:'12000001'}),false);
});
test('redacted source remains inspectable with its recorded price and strictly excludes private identifiers',async()=>{
  const {base}=await fixture(),safe={...base,evidenceRestricted:true,evidence:{kind:'restricted'}};
  assert.ok(await authenticJobBase(safe,job));assert.equal(await authenticJobBase({...safe,evidence:{...safe.evidence,versionId:signed.evidence.versionId}},job),false);
  assert.equal(await authenticJobBase(base,{...job,customerId:id(10)}),false);
});
test('successors use the current source and journal hash and require complete categories and a correction reason',async()=>{
  const {report,facts}=await fixture(),d=clauseDraft(facts),head={...report,latest:facts,revision:1,sha256:facts.sha256};
  assert.throws(()=>prepareFacts(head,d));d.reason='Corrected citation page';d.groups.work.lines[0].locator='3.2';const cmd=prepareFacts(head,d);
  assert.equal(cmd.expectedSha256,facts.sha256);assert.equal(cmd.clauses[0].locator,'3.2');assert.equal(facts.data.clauses[0].locator,'3.1');
  d.groups.price.lines[0].code=d.groups.work.lines[0].code;assert.throws(()=>prepareFacts(head,d));assert.throws(()=>prepareFacts({...head,canSave:false},draft()));
  for(const g of Object.values(d.groups)){g.missing=true;g.reason='Reviewed signed source';}assert.throws(()=>prepareFacts(head,d));
});
