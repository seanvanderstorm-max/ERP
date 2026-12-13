import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {supplementCommand} from '../../src/supplements/service.js';
import {manualClaimFixture} from './manual-claim-fixture.js';

type Edition={id:string;revision:number;sha256:string;sourceSha256:string};
type Review={id:string;sha256:string;createdAt:string};

export async function manualPackageFixture(options:Parameters<typeof manualClaimFixture>[0]={}){
  const f=await manualClaimFixture(options);
  try {
    return {...f,...await packageForClaim(f,f.claim.id)};
  } catch(e){await f.close();throw e;}
}

export async function packageForClaim(f:Awaited<ReturnType<typeof manualClaimFixture>>,claimId:string){
    const data={title:'Extra flashing labor',reference:'',description:'Initial field scope',requestedCents:'21000',
      responseCents:null,status:'draft',observedDate:'',notes:''};
    const supplement=(await supplementCommand(f.db.pool,f.writer,'create',{claimId,claimRevision:1,data},randomUUID())).result.record;
    const path='/v1/supplements/'+supplement.id;
    const get=(suffix:string,actor='reader')=>f.app.inject({url:path+suffix,headers:{authorization:actor}});
    const post=(suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>f.app.inject({method:'POST',url:path+suffix,payload,
      headers:{authorization:actor,'idempotency-key':key}});
    const prepare=async():Promise<Edition>=>{
      const list=await get('/package-editions','writer');
      assert.equal(list.statusCode,200,list.body);
      const {revision,items,currentSourceSha256}=list.json();
      const saved=await post('/package-editions',{expectedRevision:revision,expectedSha256:items[0]?.sha256??null,
        sourceSha256:currentSourceSha256,note:'Prepare field scope'});
      assert.equal(saved.statusCode,201,saved.body);
      return saved.json().edition;
    };
    const review=async(edition:Edition,decision:'approve'|'return'):Promise<Review>=>{
      const res=await post('/package-reviews',{editionId:edition.id,editionRevision:edition.revision,editionSha256:edition.sha256,
        sourceSha256:edition.sourceSha256,decision,reason:decision==='approve'?'Verified field scope':'Confirm field scope'},randomUUID(),'reviewer');
      assert.equal(res.statusCode,201,res.body);
      return res.json().event;
    };
    const revise=async(description:string)=>{
      const current=await get('','writer');
      assert.equal(current.statusCode,200,current.body);
      return supplementCommand(f.db.pool,f.writer,'update',{data:{...data,description}},randomUUID(),supplement.id,current.json().revision);
    };
    const submission=(edition:Edition,approval:Review)=>({editionId:edition.id,editionRevision:edition.revision,editionSha256:edition.sha256,
      sourceSha256:edition.sourceSha256,reviewId:approval.id,reviewSha256:approval.sha256,submittedDate:approval.createdAt.slice(0,10),
      channel:'carrier_portal',recipient:'Fixture carrier',submissionReference:'PORTAL-'+edition.revision,sourceReference:'Saved carrier portal confirmation'});
    const recordApprovedSubmission=async()=>{
      const edition=await prepare(),approval=await review(edition,'approve');
      const response=await post('/package-submissions',submission(edition,approval));
      assert.equal(response.statusCode,201,response.body);
      return response.json().event;
    };
    return {supplement,path,getPackage:get,postPackage:post,prepare,review,revise,submission,recordApprovedSubmission};
}
