import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRecord} from '../../src/commands/receipt.js';
import {createApp} from '../../src/http/app.js';
import {provisionMembership} from '../../scripts/provision-identity.js';
import {fileHead} from './depreciation-file.js';
import {manualClaimFixture} from './manual-claim-fixture.js';
export type V=Record<string,any>;
export function wipSaved(r:{statusCode:number;body:string;json():V}):V{assert.equal(r.statusCode,201,r.body);return r.json().event;}
export async function workpaperFixture(options:{signedDate?:string}={}){
  const f=await manualClaimFixture({multiBranchWriters:true});
  try{
    const job=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,
      branchId:f.job.branchId,name:'Commercial school reroof',number:'COMMERCIAL-WIP'}})).result.record;
    const grants=['jobs:read','contracts:read','finance:read','finance:write','finance:export'],member=await provisionMembership(f.db.owner,{
      issuer:'https://workpaper.example.test',subject:'finance-without-document-access',tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds:[String(job.branchId)],
      grants,operator:'fixture',reason:'Scoped contract facts without the private contract rights'}),restricted={...f.writer,subject:member.id,branchIds:[String(job.branchId)],grants};
    const actors:Record<string,typeof restricted|typeof f.writer>={writer:f.writer,reviewer:f.reviewer,restricted};
    const app=createApp({pool:f.db.pool,authenticate:async token=>actors[token??'writer']!}),J='/v1/jobs/'+job.id,W='/wip-workpaper/contract-facts',B='/signed-base';
    const get=(suffix:string,who='writer')=>app.inject({url:J+suffix,headers:{authorization:who}});
    const post=(suffix:string,payload:V,key:string=randomUUID(),who='writer')=>app.inject({method:'POST',url:J+suffix,headers:{authorization:who,'idempotency-key':key},payload});
    const baseInput={action:'record',expectedRevision:0,expectedSha256:null,customerId:job.customerId,contractReference:'School roof agreement 29',
      convertedJobReference:'Work authorization TX-29',signer:'School representative',signedDate:options.signedDate??f.day,originalAmountCents:'10000000',
      evidence:{kind:'external_reference',reference:'Commercial contract safe, file 29',sha256:'3'.repeat(64)}};
    const draft=wipSaved(await post(B,baseInput)),signed=wipSaved(await post(B,{action:'verify',...fileHead(draft),reviewNote:'Checked signed original'},randomUUID(),'reviewer'));
    const clauses=[{code:'ROOF',kind:'work',locator:'Exhibit A, 1.1',wording:'Replace the main membrane.'},{code:'FLASH',kind:'work',locator:'Exhibit A, 1.2',wording:'Replace parapet flashing.'},
      {code:'SIGNOFF',kind:'acceptance',locator:'Article 4',wording:'The owner signs at substantial completion.'},{code:'PRICE',kind:'price',locator:'Article 6',wording:'The agreed price is $100,000.'}];
    const cite={action:'record_clauses',expectedRevision:0,expectedSha256:null,baseRevision:signed.revision,baseSha256:signed.sha256,clauses,notStated:[],reason:null};
    return {...f,job,restricted,app,J,W,B,signed,baseInput,clauses,cite,get,post,close:async()=>{await app.close();await f.close();}};
  }catch(e){await f.close();throw e;}
}
