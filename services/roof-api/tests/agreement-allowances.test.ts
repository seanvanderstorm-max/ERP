import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roofSectionJourney,reference as ref} from './helpers/roof-section-journey.js';
import {sectionPrerequisites,sectionCases,caseValues} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('agreement allowance restores exact units and binds work, period and covered agreement version',()=>roofSectionJourney(async j=>{
  await j.seed('P7GK');
  await j.reject('P7GJ',{fromOn:'2025-06-01'},/already covers/i);
  await j.reject('P7GK',{units:3,workRef:'Additional work'},/remaining allowance/i);
  await j.reject('P7GK',{units:1,workRef:'No measurement',partialBasis:''},/partial visits/i);
  await j.save('P7GJ',{code:'Whole inspection',unit:'Inspection'},'wholeInspection');
  await j.reject('P7GK',{allowance:ref('wholeInspection'),workRef:'Only part of the roof'},/partial visits/i);
  await j.reject('P7GK',{units:1,workRef:'  WORK ORDER 701 LINE 4  '},/already uses an allowance/i);
  await j.save('P7GL');await j.reject('P7GL',{},/already been restored/i);
  await j.save('P7GK',{units:4},'correctedUse');
  await j.reject('P7GK',{units:1,workRef:'Extra cleaning'},/remaining allowance/i);
  await j.save('P7DV',{reference:'SECOND-AGREEMENT'},'secondDraft');
  await j.save('P7DW',{agreement:ref('secondDraft')},'secondTerm');
  await j.save('P7GI',{version:ref('secondTerm')},'secondAsset');
  await j.save('P7GJ',{asset:ref('secondAsset')},'secondAllowance');
  await j.reject('P7GK',{allowance:ref('secondAllowance')},/within the authorized allowance period and version/i);
}));

test('selected allowance balances and immutable snapshots show four, then two, then four again',async()=>{
  const f=await serviceTicketFixture();
  try{
    const s=await sectionPrerequisites(f,'P7GK'),allowance=s.refs.get('P7GJ')!,p='/'+s.section.id;
    const read=async(id:string)=>{const response=await s.api.get(p+'/allowance-balance/'+id,'reader');assert.equal(response.statusCode,200,response.body);return response.json();};
    const initial=await read(allowance);assert.equal(initial.authorized,4);assert.equal(initial.remaining,4);assert.equal(initial.latestSha256,s.section.latestSha256);
    let section=s.section;
    const post=async(kind:string,values:object)=>{
      const response=await s.api.post(p+'/observations/'+kind,{expectedRevision:section.revision,expectedSha256:section.latestSha256,values});
      assert.equal(response.statusCode,201,response.body);section=response.json().section;return response.json().event;
    };
    const use=await post('allowance_use',s.values);s.refs.set('P7GK',use.id);
    assert.match(use.summary,/2 of 4 units remaining/);
    const used=await read(use.id);assert.equal(used.used,2);assert.equal(used.remaining,2);assert.equal(used.sourceSha256,use.sha256);assert.equal(used.allowanceSha256,initial.allowanceSha256);
    const corrected=await post('allowance_restore',caseValues(sectionCases.P7GL!.values,s.refs));assert.match(corrected.summary,/4 of 4 units remaining/);
    const restored=await read(allowance);assert.equal(restored.remaining,4);assert.equal(restored.used,0);assert.equal(restored.latestSha256,corrected.sha256);
    const history=await s.api.get(p+'/history','reader');assert.equal(history.statusCode,200,history.body);
    assert.equal(history.json().items.find((e:{id:string})=>e.id===use.id).summary,use.summary);
    for(const actor of ['offsite','otherCompany'])assert.ok([403,404].includes((await s.api.get(p+'/allowance-balance/'+allowance,actor)).statusCode));
  }finally{await f.close();}
});
