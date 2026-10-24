import {createHash} from 'node:crypto';
import {stableJSON} from '../estimates/service.js';
import {exact,estimateText,calculateEstimate} from '../estimates/calculation.js';
import {ApiError} from '../domain/errors.js';
type V=Record<string,any>;
export const proposalHash=(v:any)=>createHash('sha256').update(stableJSON(v)).digest('hex');
export const templates=[
 {id:'scope_first',version:1,name:'Scope first',sectionOrder:['scope','pricing','terms'],headings:{scope:'Included scope',pricing:'Price summary',terms:'Payment terms',exclusions:'Exclusions',alternatives:'Alternatives and options'}},
 {id:'price_first',version:1,name:'Price first',sectionOrder:['pricing','scope','terms'],headings:{scope:'Included scope',pricing:'Price summary',terms:'Payment terms',exclusions:'Exclusions',alternatives:'Alternatives and options'}}
];
export function normalizeContent(v:V){
 exact(v,['templateId','templateVersion','companyName','includedScope','exclusions','alternativesNote','paymentTerms','issueDate','validUntil','pricingPresentation']);
 if(!templates.some(t=>t.id===v.templateId&&t.version===v.templateVersion)||!['summary','itemized'].includes(v.pricingPresentation))throw new ApiError('INVALID_PROPOSAL',400,'Choose a supported versioned template and price presentation');
 const date=(x:any)=>{if(x===null)return null;if(typeof x!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x)throw new ApiError('INVALID_PROPOSAL',400,'Use a valid date');return x;};
 const c={templateId:v.templateId,templateVersion:v.templateVersion,companyName:estimateText(v.companyName,200),includedScope:estimateText(v.includedScope,8000),exclusions:estimateText(v.exclusions,4000),alternativesNote:estimateText(v.alternativesNote,4000),paymentTerms:estimateText(v.paymentTerms,4000),issueDate:date(v.issueDate),validUntil:date(v.validUntil),pricingPresentation:v.pricingPresentation};
 if(c.issueDate&&c.validUntil&&c.validUntil<c.issueDate)throw new ApiError('INVALID_PROPOSAL',400,'Validity must end on or after the issue date');return c;
}
export const emptyContent=()=>({templateId:'scope_first',templateVersion:1,companyName:'',includedScope:'',exclusions:'',alternativesNote:'',paymentTerms:'',issueDate:null,validUntil:null,pricingPresentation:'summary'});
export function unresolvedContent(c:V){return ['companyName','includedScope','exclusions','alternativesNote','paymentTerms','issueDate','validUntil'].filter(k=>!c[k]);}
// This projection is the entire customer-facing contract. Never spread estimate/inspection objects here.
export function proposalPresentation(r:V){
 const c=normalizeContent(r.content),s=r.sourceSnapshot,source=s.estimate;
 const reproduced=calculateEstimate(source.commercial,source.sourceSnapshot);
 if(source.state!=='approved'||reproduced.unresolved.length||stableJSON(reproduced)!==stableJSON(source.totals))throw new ApiError('PROPOSAL_INTEGRITY',503,'Approved source calculation cannot be reproduced');
 const template=templates.find(t=>t.id===c.templateId&&t.version===c.templateVersion)!;
 const lines=source.commercial.assemblies.flatMap((a:V)=>a.lines.map((l:V)=>{const total=source.totals.lines.find((t:V)=>t.key===l.key);return {key:l.key,assembly:a.label,label:l.label,quantity:l.quantity,unit:l.unit,netSalesCents:total.netSalesCents,taxCents:total.taxCents};}));
 const sum=(key:string)=>lines.reduce((n:bigint,l:V)=>n+BigInt(l[key]),0n).toString();
 if(sum('netSalesCents')!==source.totals.netSalesCents||sum('taxCents')!==source.totals.taxCents||BigInt(source.totals.netSalesCents)+BigInt(source.totals.taxCents)!==BigInt(source.totals.totalCents))throw new ApiError('PROPOSAL_INTEGRITY',503,'Proposal price does not reconcile to its approved estimate');
 return {rendererVersion:'proposal-v1',title:r.title,companyName:c.companyName,customer:s.customer,property:s.property,template,issueDate:c.issueDate,validUntil:c.validUntil,includedScope:c.includedScope,exclusions:c.exclusions,alternativesNote:c.alternativesNote,paymentTerms:c.paymentTerms,pricingPresentation:c.pricingPresentation,lines:c.pricingPresentation==='itemized'?lines:[],totals:{currency:'USD',salesSubtotalCents:source.totals.salesSubtotalCents,discountCents:source.totals.discountCents,netSalesCents:source.totals.netSalesCents,taxCents:source.totals.taxCents,totalCents:source.totals.totalCents}};
}
