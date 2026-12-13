import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {proposalHash} from '../../src/proposals/presentation.js';
import {manualPackageFixture} from './manual-package-fixture.js';

export async function linkedPackageFixture(options:Parameters<typeof manualPackageFixture>[0]={}){
  const f=await manualPackageFixture(options);
  try{
    const source={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,estimateDate:f.day};
    const carrierLines=[{code:'FIELD',description:'Side addition',amountCents:'0',scopeStatus:'excluded',scopeReason:'Addition absent from diagram',sourceLocator:'Page 3'},
      {code:'FLASH',description:'Wall flashing',amountCents:'2000'}];
    const contractorLines=[{code:'FIELD',description:'Side addition',amountCents:'9000',measuredQuantity:'12.5',measuredUnit:'SQ',sourceLocator:'Roof plan S-4'},
      {code:'FLASH',description:'Wall flashing',amountCents:'5000'},{code:'TRIM',description:'Selected later',amountCents:'1000'}];
    const ev=async(path:string,body:object,actor='writer')=>{
      const result=await f.post(path,body,randomUUID(),actor);assert.equal(result.statusCode,201,result.body);return result.json().event;
    };
    const carrier=await ev('/carrier-estimate',{...source,sourceReference:'Carrier itemization',lines:carrierLines});
    const contractor=await ev('/contractor-scope',{...source,sourceReference:'Field inspection',lines:contractorLines});
    const draft=await ev('/variance-worksheet',{action:'prepare',expectedRevision:0,expectedSha256:null,reviewScope:'source_facts',
      carrierSha256:carrier.sha256,contractorSha256:contractor.sha256,decisions:['FIELD','FLASH','TRIM'].map(code=>({code,disposition:'pursue_supplement',note:'Verify '+code+' scope.'}))});
    const worksheet=await ev('/variance-worksheet',{action:'approve',expectedRevision:draft.revision,expectedSha256:draft.sha256},'reviewer');
    const supplementPin={supplementRevision:f.supplement.revision,supplementSha256:proposalHash(f.supplement)};
    const posted=await f.postPackage('/worksheet-links',{...supplementPin,expectedRevision:0,worksheetRevision:worksheet.revision,worksheetSha256:worksheet.sha256,codes:['FIELD','FLASH']});
    assert.equal(posted.statusCode,201,posted.body);const link=posted.json().event;
    const reverseLink=async()=>{
      const reversed=await f.postPackage('/worksheet-links/reversals',{...supplementPin,expectedRevision:1,expectedCorrectionRevision:0,linkId:link.id,
        linkSha256:link.sha256,reason:'Review a corrected selection.'});assert.equal(reversed.statusCode,201,reversed.body);
    };
    return {...f,source,carrierLines,contractorLines,carrier,contractor,worksheet,link,reverseLink};
  }catch(e){await f.close();throw e;}
}
