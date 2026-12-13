import assert from 'node:assert/strict';
import {mortgageCheckFixture} from './mortgage-case.js';

export const caseHead=(v:Record<string,any>)=>({expectedRevision:v.revision,expectedSha256:v.sha256});
export async function mortgageDrawFixture(){
  const f=await mortgageCheckFixture();
  try{
    const opened=await f.post(f.C,f.command(f.check));assert.equal(opened.statusCode,201,opened.body);
    const drawTerms={action:'record_draw_terms',...caseHead(opened.json().event),drawReference:'Draw A',lenderName:'Residential draw department',
      conditions:'Document dry-in before inspection',maximumCents:'10400',termsDate:null,sourceReference:'Draw notice A'};
    const response=await f.post(f.C,drawTerms);assert.equal(response.statusCode,201,response.body);
    const draw=response.json().event;
    const schedule={action:'schedule_inspection',...caseHead(draw),drawId:draw.id,termsSha256:draw.sha256,inspectionReference:'A-Inspection 1',
      scheduledDate:'2026-11-01',scheduledAt:null,inspectorName:'Lender field desk',location:null,sourceReference:'Appointment notice #12'};
    return {...f,drawTerms,draw,schedule};
  }catch(e){await f.close();throw e;}
}
