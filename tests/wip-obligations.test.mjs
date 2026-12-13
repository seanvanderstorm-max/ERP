import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticObligation,obligationCommand,validObligationView,verifyObligationSource} from '../src/lib/wip-obligations.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),hash='a'.repeat(64),job={id:id(1),branchId:id(2),customerId:id(3)};
const base={id:id(4),revision:2,sha256:hash,contractReference:'C-4',signedDate:'2026-04-01',originalAmountCents:'600000',apiPath:'/v1/jobs/'+job.id+'/signed-base/revisions/2'};
const work=(code,locator,wording)=>({code,locator,wording,kind:'work'}),components=[work('ROOF','1.1','Recover deck'),work('PARAPET','1.2','Reflash parapet')];
const shared={jobId:job.id,branchId:job.branchId,customerId:job.customerId,actor:'controller',createdAt:'2026-05-05T10:00:00Z',revision:1,previousSha256:null,financialEffect:'none'};
const assign={code:'ROOFING',title:'Roof assembly',description:'Deliver roof assembly.',workCodes:['ROOF']};
async function stamp(e){return {...e,sha256:await handoffReportHash(e)};}
async function fixture(){
  const record=await stamp({...shared,id:id(5),action:'record_clauses',base,data:{clauses:components,notStated:[{kind:'price',reason:'Outside work appendix'},{kind:'acceptance',reason:'Checked clause register'}],reason:null}});
  const facts={id:record.id,revision:record.revision,sha256:record.sha256,apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/contract-facts/revisions/1'};
  const e=await stamp({...shared,id:id(6),action:'assign_obligations',facts,base,data:{obligations:[assign],unassigned:[components[1]],reason:null}});
  const current={facts,workComponents:components,latest:e,latestRestricted:false,revision:1,sha256:e.sha256,sourceCurrent:true,currentObligations:[assign],unassigned:[components[1]],canSave:true,financialEffect:'none'};
  return {record,e,current};
}
test('retains signed source citations, partial assignments and exact excluded work in the edition',async()=>{
  const {record,e,current}=await fixture();assert.ok(await authenticObligation(e,job));assert.ok(await validObligationView(current,job));assert.ok(await verifyObligationSource(e,record,job));
  assert.equal(await validObligationView({...current,unassigned:[]},job),false);
  const hidden={...current,latest:null,latestRestricted:true,canSave:false,workComponents:[],currentObligations:[],unassigned:[]};
  assert.ok(await validObligationView(hidden,job));assert.equal(await validObligationView({...hidden,unassigned:[components[0]]},job),false);
  assert.equal(await verifyObligationSource(e,{...record,base:{...base,originalAmountCents:'0'}},job),false);
});
test('changed facts expose all work for a new assignment and preserve the historical map',async()=>{
  const {current}=await fixture(),revised={...current.facts,id:id(9),revision:2,sha256:'b'.repeat(64),apiPath:current.facts.apiPath.slice(0,-1)+'2'};
  const next={...current,facts:revised,sourceCurrent:false,currentObligations:[],unassigned:components};
  assert.ok(await validObligationView(next,job));assert.equal(await validObligationView({...next,currentObligations:[assign]},job),false);
  const command=obligationCommand(next,[],'Withdraw earlier assignments pending controller clarification');
  assert.equal(command.expectedSha256,current.sha256);assert.equal(command.factsSha256,revised.sha256);assert.deepEqual(command.obligations,[]);
});
test('a signed component may be assigned once and the first saved map requires at least one genuine assignment',async()=>{
  const {current}=await fixture(),r={...current,revision:0,sha256:null};
  for(const entries of [[],[{...assign,workCodes:[]}],[assign,{...assign,code:'SECOND'}],[{...assign,workCodes:['UNSEEN']}],[{...assign,code:'-A'}]])assert.throws(()=>obligationCommand(r,entries,''));
  assert.deepEqual(obligationCommand(r,[{...assign,workCodes:['PARAPET','ROOF']}],'').obligations[0].workCodes,['PARAPET','ROOF']);
});
