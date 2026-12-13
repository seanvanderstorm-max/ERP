import assert from 'node:assert/strict';
import {serviceTicketFixture,openingValues} from './service-ticket-fixture.js';
import {sectionTestApi,registrationValues,sectionCases,caseValues} from './roof-section-cases.js';
export async function sectionWorkflow(){
 const f=await serviceTicketFixture();try{
 const api=sectionTestApi(f),start=await api.post('',{jobRevision:f.job.revision,values:registrationValues});assert.equal(start.statusCode,201,start.body);
 let section=start.json().section;const path='/'+section.id,refs=new Map<string,string>([['P7DI',start.json().event.id]]);
 async function save(kind:string,values:Record<string,unknown>,status=201){
  const r=await api.post(path+'/observations/'+kind,{expectedRevision:section.revision,expectedSha256:section.latestSha256,values});
  assert.equal(r.statusCode,status,r.body);if(status!==201)return r.json();section=r.json().section;return r.json().event;
 }
 const t1=await f.open(),t2=await f.open({...openingValues,subject:'Return service for rear dormer leak'});refs.set('ticket',t1.id);
 const earlier=await save('service_link',{ticket:t1.id,relationship:'Repair',reason:'Original leak service'}),later=await save('service_link',{ticket:t2.id,relationship:'Repair',reason:'Return to the same roof leak'});refs.set('P7DM',earlier.id);
 const repeat=await save('repeat_service',{earlier:earlier.id,returned:later.id,earlierOn:'2025-01-01',returnedOn:'2025-01-05',source:'Dispatch notes connect the leak visits'});
 async function seed(key:string):Promise<string>{
   if(refs.has(key))return refs.get(key)!;const s=sectionCases[key]!;for(const prereq of s.requires??[])await seed(prereq);
   const e=await save(s.kind,caseValues(s.values,refs));refs.set(key,e.id);return e.id;
 }
 async function report(kind:string,day:string){const r=await api.get(path+'/service-review?'+new URLSearchParams({kind,day}),'reader');assert.equal(r.statusCode,200,r.body);return r.json();}
 return {...f,sectionId:section.id,earlier,later,repeat,save,seed,report,refs};
 }catch(e){await f.close();throw e;}
}