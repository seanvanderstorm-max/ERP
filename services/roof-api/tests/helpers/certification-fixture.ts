import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/http/app.js';
import {withScope} from '../../src/db/scope.js';
import {setupDatabase} from './database.js';
import {billingFixture} from './billing-fixture.js';
import {provisionMembership,operatingGrants} from '../../scripts/provision-identity.js';

export async function certificateFixture(){
 const db=await setupDatabase();
 try{
  const f=await billingFixture(db),base=f.writer,accounts=[];
  for(const subject of ['preparer','reviewer']){
   const grants=[...new Set([...operatingGrants,...['read','write','submit','review'].map(g=>'commercial-schedules:'+g)])];
   const row=await provisionMembership(db.owner,{issuer:'https://certificate.example.test',subject,tenantId:base.tenantId,entityId:base.entityId,
    branchIds:base.branchIds,grants,operator:'test',reason:'Independent certification test'});
   accounts.push({...base,subject:row.id,grants});
  }
  const [writer,reviewer]=accounts;
  const app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?reviewer!:token==='wrongBranch'?{...writer!,branchIds:[]}:token==='noGrant'?{...writer!,grants:[]}:writer!});
  const id=(await withScope(db.owner,base,async c=>(await c.query('SELECT id FROM roof_ops.contract WHERE job_id=$1',[f.job.id])).rows[0])).id;
  const url='/v1/contracts/'+id,progress=url+'/commercial-progress',schedule=url+'/commercial-schedule',list=url+'/progress-certificates';
  const get=async(endpoint:string,token='writer')=>{const r=await app.inject({url:endpoint,headers:{authorization:token}});assert.equal(r.statusCode,200,r.body);return r.json();};
  const post=(endpoint:string,body:object,token='writer',key:string=randomUUID())=>app.inject({url:endpoint,method:'POST',payload:body,headers:{authorization:token,'idempotency-key':key}});
  async function save(endpoint:string,body:object,token='writer'){const r=await post(endpoint,body,token);assert.equal(r.statusCode,201,r.body);return r.json().event;}
  const date=new Date(Date.now()-86400000).toISOString().slice(0,10);
  async function progressAction(endpoint:string,action:string,extra:object={},token='writer'){
   const s=await get(endpoint);return save(endpoint,{action,expectedRevision:s.revision,basisSha256:s.basisSha256,expectedSha256:s.latest?.sha256??null,notes:'Verified synthetic progress evidence',...extra},token);
  }
  const sch=await get(schedule);
  await progressAction(schedule,'prepare',{throughDate:date,contractAmountBasis:'net_sales',lines:[{key:'ROOF',description:'Roof works',scheduledCents:sch.basis.netSalesCents}]});
  await progressAction(schedule,'submit');await progressAction(schedule,'accept',{},'reviewer');
  async function application(throughDate:string){
   await progressAction(progress,'prepare',{throughDate,lines:[{key:'ROOF',currentCents:'5000'}]});
   await progressAction(progress,'submit');return progressAction(progress,'accept',{},'reviewer');
  }
  const accepted=await application(date),path=list+'/'+accepted.revision;
  const body=async(action:string,extra:object={},target=path)=>{const s=await get(target);return {action,progressSha256:s.application.progressSha256,expectedSha256:s.latest?.sha256??null,notes:'Synthetic certificate evidence',...extra};};
  const draft={certifiedCents:'4000',certificateDate:date,reference:'ARCH-001',certifier:'Synthetic project architect'};
  async function acceptCertificate(target=path){
   await save(target,await body('prepare',draft,target));await save(target,await body('submit',{},target));return save(target,await body('accept',{},target),'reviewer');
  }
  return {f,db,app,list,path,date,body,get,post,save,draft,accepted,application,acceptCertificate,close:async()=>{await app.close();await db.close();}};
 }catch(e){await db.close();throw e;}
}
