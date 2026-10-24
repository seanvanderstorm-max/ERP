import type {Pool} from 'pg';
import {inspectionFixture} from './inspection-fixture.js';
import {inspectionCommand} from '../../src/inspections/service.js';
export const costLine=(key='roof',overrides:Record<string,any>={})=>({key,label:'Roof materials',category:'material',quantity:'10',unit:'squares',quantityBasis:'estimated',measurementIndex:null,sourceNote:'Manual roof scope assumption',wastePercent:'10',unitCost:'100',priceProvenance:{kind:'manual',reference:'Synthetic planning price',asOf:'2026-10-17'},pricing:{mode:'markup',markupPercent:'25',unitPrice:null},taxClass:'taxable',notes:'',...overrides});
export const explicitTax={status:'explicit',ratePercent:'8.25',reason:'Synthetic numerical fixture only; not a Texas tax decision'};
export const assembly=(lines:any[])=>[{key:'main',label:'Main roof assembly',notes:'Synthetic',lines}];
export async function completedEstimateSource(db:{pool:Pool;owner:Pool}){
 const f=await inspectionFixture(db);await inspectionCommand(db.pool,f.ctx,'update',{observedDate:'2026-10-17',findings:{...f.findings,measurements:[{label:'Verified roof area',value:10,unit:'squares',basis:'verified',method:'Synthetic field measurement'}]},answers:f.answers},'estimate-source-findings',f.inspection.id,1);
 const inspection=(await inspectionCommand(db.pool,f.ctx,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Synthetic estimate source reviewed'},'estimate-source-complete',f.inspection.id,2)).result.record;
 return {...f,inspection,commercial:{assemblies:assembly([costLine()]),discount:'0',taxPolicy:explicitTax}};
}
