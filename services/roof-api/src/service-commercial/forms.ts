import {ApiError} from '../domain/errors.js';
import type {Values,ServiceField} from '../service-tickets/forms.js';
import {serviceLaborMinutes} from '../service-tickets/costing-forms.js';
import {additionalForms} from './extra-forms.js';

export type {Values,ServiceField};
export type CommercialSource={
  id:string;jobId:string;ticketId:string;kind:string;actor:string;revision:number;previousSha256:string|null;
  sha256:string;createdAt:string;values:Values;summary?:string;amountCents?:string;ticketRevision?:number;ticketSha256?:string;
};
export type CommercialEvent=CommercialSource&{ticketRevision:number;ticketSha256:string};
type Rule=(values:Values,history:CommercialSource[],actor:string)=>string;
export type CommercialForm={
  kind:string;title:string;group:string;grant:'cost:write'|'cost:review'|'billing:write'|'billing:review'|'billing:submit';
  fields:ServiceField[];requires?:string[];
  validate?:(values:Values,history:CommercialSource[],actor:string)=>string|void;
  amount?:Rule;summarize?:Rule;
};

const laborMinutes=(values:Values,history:CommercialSource[])=>{
  const labor=history.find(e=>e.id===values.labor&&e.kind==='labor_time');
  const minutes=labor&&serviceLaborMinutes(labor.values.startTime!,labor.values.endTime!);
  if(!minutes)throw new ApiError('INVALID_REQUEST',400,'Select a recorded technician time interval.');
  return minutes;
};
function costOfLabor(values:Values,history:CommercialSource[]){
  return ((BigInt(laborMinutes(values,history))*BigInt(values.rateCents!)+30n)/60n).toString();
}
function dollars(cents:string){
  const value=BigInt(cents);
  return '$'+(value/100n).toString()+'.'+(value%100n).toString().padStart(2,'0');
}
const labor:CommercialForm={
  kind:'labor_cost',title:'Value recorded technician time',group:'Service costs',grant:'cost:write',requires:['labor_time'],
  fields:[
    {key:'labor',label:'Technician time entry',type:'event-reference',required:true,referenceKind:'labor_time'},
    {key:'rateCents',label:'Hourly labor cost',type:'integer',required:true,min:0,max:100000000},
    {key:'source',label:'Hourly cost source',type:'text',required:true,max:200}
  ],
  validate(values,history){
    if(history.some(e=>e.kind==='labor_void'&&e.values.labor===values.labor))return 'This technician time interval was voided.';
    if(history.some(e=>e.kind==='labor_cost'&&e.values.labor===values.labor&&
      !history.some(v=>v.kind==='bill_line_void'&&v.values.line===e.id)))return 'This time interval already has a labor cost.';
  },
  amount:costOfLabor,
  summarize:(values,history)=>laborMinutes(values,history)+' minutes · labor cost '+dollars(costOfLabor(values,history))
};
export const commercialForms:CommercialForm[]=[labor,...additionalForms];

export function publicCommercialForm({validate,amount,summarize,...definition}:CommercialForm){return definition;}
export function prerequisites(form:CommercialForm,history:CommercialSource[]){
  return (form.requires??[]).every(kind=>history.some(e=>e.kind===kind));
}
export function validateCommercial(form:CommercialForm,values:Values,history:CommercialSource[],actor:string){
  for(const field of form.fields){
    if(field.type!=='event-reference'||values[field.key]===undefined)continue;
    const found=history.find(e=>e.id===values[field.key]);
    const kinds=field.referenceKinds??(field.referenceKind?[field.referenceKind]:[]);
    if(!found||(kinds.length&&!kinds.includes(found.kind)))throw new ApiError('INVALID_REQUEST',400,'Select a matching entry on this ticket for '+field.label+'.');
  }
  const message=form.validate?.(values,history,actor);
  if(message)throw new ApiError('INVALID_REQUEST',400,message);
}
