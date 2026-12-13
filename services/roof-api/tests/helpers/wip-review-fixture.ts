import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/http/app.js';
import {withScope} from '../../src/db/scope.js';
import {billingFixture} from './billing-fixture.js';
import {setupDatabase} from './database.js';
import {provisionMembership,operatingGrants} from '../../scripts/provision-identity.js';

export async function wipFixture(){
  const db=await setupDatabase();
  try{
    const f=await billingFixture(db),grants=[...operatingGrants,'commercial-schedules:read'];
    async function member(subject:string){
      const m=await provisionMembership(db.owner,{issuer:'https://wip.invalid',subject,tenantId:f.writer.tenantId,
        entityId:f.writer.entityId,branchIds:[...f.writer.branchIds],grants,operator:'fixture',reason:'WIP integration review'});
      return {...f.writer,subject:m.id,grants};
    }
    const writer=await member('writer'),reviewer=await member('reviewer');
    const id=await withScope(db.owner,writer,async c=>(await c.query('SELECT id FROM roof_ops.contract WHERE job_id=$1',[f.job.id])).rows[0].id);
    const app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?reviewer:token==='restricted'?{...writer,grants:writer.grants.filter(g=>g!=='finance:export')}:writer});
    const url='/v1/contracts/'+id+'/commercial-wip/';
    async function read(kind:string,actor='writer'){
      const r=await app.inject({url:url+kind,headers:{authorization:actor}});
      assert.equal(r.statusCode,200,r.body);return r.json();
    }
    async function decide(kind:string,action:string,fields:object={},actor='writer',code=201){
      const state=await read(kind,actor);
      const request={method:'POST' as const,url:url+kind,headers:{authorization:actor,'idempotency-key':randomUUID()},
        payload:{action,expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,basisSha256:state.basisSha256,
          notes:'WIP control and cutoff checked',...fields}};
      const r=await app.inject(request);assert.equal(r.statusCode,code,r.body);
      return {result:r.json(),retry:()=>app.inject(request)};
    }
    const fields=(input:object,cutoff=f.day)=>({cutoff,evidence:{documentId:f.file.document.id,versionId:f.file.version.id},input});
    const net=BigInt((await read('forecast')).basis.netSalesCents);
    assert.ok(net>=100n);
    const forecastInput=(amount=(net*8n/10n).toString())=>({method:'cost_to_cost',pendingChanges:'exclude',forecastCents:amount,
      policyReference:'Approved synthetic method 24',eligibleCostRules:'Include undisputed costs incurred on this job',exclusions:'Exclude rework, disputed costs and uninstalled stored materials'});
    const actual=(net*32n/100n).toString(),measurementInput={source:'document',documentedCents:actual,excludedCents:'0',
      costRegisterReference:'Private synthetic cost register',eligibilityReason:'Reviewed current-period work against the policy'};
    const billingInput={source:'document',documentedCents:(net/2n).toString(),includedRetainageCents:(net/20n).toString(),
      billingReference:'Approved synthetic invoice and credit register',reconciliationNotes:'Includes billed retainage before tax'};
    async function approve(kind:string,input:object){
      await decide(kind,'prepare',fields(input));await decide(kind,'submit');
      return (await decide(kind,'accept',{},'reviewer')).result.event;
    }
    return {db,app,url,id,net,writer,reviewer,read,decide,fields,approve,forecastInput,measurementInput,billingInput,day:f.day,
      close:async()=>{await app.close();await db.close();}};
  }catch(e){await db.close();throw e;}
}
