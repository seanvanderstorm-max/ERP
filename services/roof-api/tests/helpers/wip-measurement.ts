import {randomUUID} from 'node:crypto';
import {forecastFixture} from './wip-forecast-detail.js';
import {wipSaved,type V} from './wip-workpaper.js';
export async function measurementFixture(){
  const f=await forecastFixture();try{
    const M='/wip-workpaper/measurements/'+f.cutoff,measurement=async(who='writer')=>(await f.get(M,who)).json();
    const price=wipSaved(await f.post(f.B,f.bridgeCommand((await f.get(f.B)).json())));
    const make=async(future:string)=>wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),{labor:{remainingEstimateCents:future,eligibleRemainingEstimateCents:future,
      basis:'The supervisor reconciled remaining eligible labor against the contract scope.'}})));
    const prepare=(s:V)=>({action:'prepare_measurement',expectedRevision:s.revision,expectedSha256:s.sha256,candidateSha256:s.candidate.sha256,reason:'Checked eligible actual and forecast cost with the signed price.'});
    const decision=(s:V,p:V,mode='accept')=>({action:'review_measurement',expectedRevision:s.revision,expectedSha256:s.sha256,targetId:p.id,targetSha256:p.sha256,decision:mode,reason:'Independent controller review of the exact calculation.'});
    const accept=async(p:V)=>wipSaved(await f.post(M,decision(await measurement(),p),randomUUID(),'reviewer'));
    return {...f,M,price,measurement,make,prepareMeasurement:prepare,measureDecision:decision,accept};
  }catch(e){await f.close();throw e;}
}
