import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {uuidPattern} from '../auth/context.js';
export type V=Record<string,any>;
const scale=10000000000n;
const fail=(message:string):never=>{throw new ApiError('INVALID_MATERIAL_RECEIPT',400,message);};
export function quantity(value:any):bigint{if(typeof value!=='string'||! /^(?:0|[1-9]\d{0,12})(?:\.\d{1,10})?$/.test(value))fail('Use nonnegative plain decimal quantities with at most ten decimal places');const [w,f='']=value.split('.'),n=BigInt(w)*scale+BigInt(f.padEnd(10,'0'));if(n>1000000000000n*scale)fail('Quantity exceeds supported limit');return n;}
export function quantityText(n:bigint):string{const w=n/scale,f=(n%scale).toString().padStart(10,'0').replace(/0+$/,'');return w.toString()+(f?'.'+f:'');}
export function normalizeReceipt(input:V,source:V){
 exact(input,['title','deliveredOn','destination','packingSlipRef','evidence','disposition','lines','exceptions','observations','followup']);
 const date=input.deliveredOn;if(typeof date!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)fail('Valid actual delivery date required');
 if(!['partial','complete'].includes(input.disposition))fail('Explicit partial/complete delivery declaration required');
 let evidence=null;if(input.evidence!==null){exact(input.evidence,['documentId','versionId']);if(![input.evidence.documentId,input.evidence.versionId].every(v=>typeof v==='string'&&uuidPattern.test(v)))fail('Private evidence identifiers required');evidence={documentId:input.evidence.documentId.toLowerCase(),versionId:input.evidence.versionId.toLowerCase()};}
 const ordered=source.payload.document.lines as V[];
 if(!Array.isArray(input.lines)||input.lines.length!==ordered.length||ordered.length>100)fail('Record each authorized material line, using zero for absent items');
 const seen=new Set();const lines=input.lines.map((l:V)=>{exact(l,['key','unit','received','damaged','rejected','observations']);const original=ordered.find(s=>s.key===l.key);if(!original||seen.has(l.key)||l.unit!==original.unit)fail('Unique authorized line keys and exact ordered units required; record substitutions/unit mismatches as uncredited exceptions');seen.add(l.key);const values=['received','damaged','rejected'].map(k=>quantity(l[k]));if(['count','each'].includes(l.unit)&&values.some(n=>n%scale!==0n))fail('Physical counts must be whole numbers');return {key:l.key,unit:l.unit,received:quantityText(values[0]!),damaged:quantityText(values[1]!),rejected:quantityText(values[2]!),observations:estimateText(l.observations,2000)};}).sort((a:V,b:V)=>a.key<b.key?-1:a.key>b.key?1:0);
 if(!Array.isArray(input.exceptions)||input.exceptions.length>30)fail('At most 30 uncredited delivery exceptions are supported');
 const exceptions=input.exceptions.map((e:V)=>{exact(e,['kind','lineKey','description','observedQuantity','observedUnit','disposition']);if(!['substitution','unit_mismatch','unexpected_item'].includes(e.kind)||!['rejected','held_for_supplier'].includes(e.disposition)||e.lineKey!==null&&!ordered.some(l=>l.key===e.lineKey)||e.kind!=='unexpected_item'&&e.lineKey===null)fail('Explicit exception type, authorized reference and disposition required');const q=quantity(e.observedQuantity);if(q===0n)fail('Exception quantities must be positive');return {kind:e.kind,lineKey:e.lineKey,description:estimateText(e.description,2000,true),observedQuantity:quantityText(q),observedUnit:estimateText(e.observedUnit,64,true),disposition:e.disposition};});
 if(!lines.some((l:V)=>['received','damaged','rejected'].some(k=>quantity(l[k])>0n))&&!exceptions.length)fail('Record an observed delivery quantity or uncredited exception');
 return {title:estimateText(input.title,200,true),deliveredOn:date,destination:estimateText(input.destination,1000,true),packingSlipRef:estimateText(input.packingSlipRef,200,true),evidence,disposition:input.disposition,lines,exceptions,observations:estimateText(input.observations,4000),followup:estimateText(input.followup,4000)};
}
export function receiptCalculation(data:V,source:V){return {engine:'material-receipt-v1',lines:source.payload.document.lines.map((s:V)=>{const l=data.lines.find((l:V)=>l.key===s.key)!,r=quantity(l.received),d=quantity(l.damaged),j=quantity(l.rejected);return {key:s.key,label:s.label,unit:s.unit,authorized:s.quantity,received:l.received,damaged:l.damaged,rejected:l.rejected,retained:quantityText(r+d),observed:quantityText(r+d+j)};}),uncreditedExceptions:data.exceptions.length,financialEffect:'none',inventoryEffect:'none'};}
export function receiptAssessment(data:V,source:V,consumed:Record<string,string>){
 const calculation=receiptCalculation(data,source),discrepancies:V[]=[];
 const lines=calculation.lines.map((l:V)=>{const ordered=quantity(l.authorized),used=quantity(consumed[l.key]??'0'),remaining=ordered-used,retained=quantity(l.retained),observed=quantity(l.observed);
  if(remaining<0n)throw new ApiError('MATERIAL_RECEIPT_INTEGRITY',503,'Previously accepted receipts exceed the authorized balance');
  const add=(kind:string)=>discrepancies.push({kind,lineKey:l.key});if(quantity(l.damaged)>0n)add('damaged');if(quantity(l.rejected)>0n)add('rejected');if(observed>remaining)add('over_delivery');if(data.disposition==='complete'&&retained<remaining)add('short_delivery');
  return {...l,otherRetained:quantityText(used),remainingBefore:quantityText(remaining),remainingAfter:retained<=remaining?quantityText(remaining-retained):null,overRetained:retained>remaining};
 });
 data.exceptions.forEach((e:V,index:number)=>discrepancies.push({kind:e.kind,lineKey:e.lineKey,exceptionIndex:index}));if(data.destination!==source.payload.document.destination)discrepancies.push({kind:'destination_mismatch',lineKey:null});
 return {engine:'material-receipt-review-v1',lines,discrepancies,overRetained:lines.some((l:V)=>l.overRetained),discrepancyStatus:discrepancies.length?'open':'none'};
}
