import {materialCorrections} from './material-corrections.js';
import {dispatchForms} from './dispatch-forms.js';
import {siteForms} from './site-forms.js';
import {repairsForms} from './repairs-forms.js';
import {warrantyForms} from './warranty-forms.js';
import {closeoutForms} from './closeout-forms.js';
import {costingForms} from './costing-forms.js';
import {serviceOperationsForms} from './service-operations.js';
import {uuidPattern} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';

export type Values=Record<string,string|number>;
export type TicketStatus='open'|'closed';
export type ServiceEvent={
  id:string;ticketId:string;jobId:string;kind:string;revision:number;previousSha256:string|null;
  values:Values;actor:string;createdAt:string;status:TicketStatus;summary?:string;sha256:string;
};
export type ServiceField={
  key:string;label:string;type:'text'|'textarea'|'date'|'time'|'choice'|'integer'|'event-reference'|'ticket-reference';
  required:boolean;options?:string[];min?:number;max?:number;datePolicy?:'observed';
  referenceKind?:string;referenceKinds?:string[];
};
// Append newly released actions here. Dates without an observed policy can be
// scheduled in the future. Reference fields point to earlier events on this ticket.
export type ServiceForm={
  kind:string;title:string;group?:string;fields:ServiceField[];requires?:string[];fromStatus?:TicketStatus;toStatus?:TicketStatus;
  validate?:(values:Values,history:ServiceEvent[])=>string|void;
  summarize?:(values:Values,history:ServiceEvent[])=>string;
};
const intakeForms:ServiceForm[]=[
  {kind:'intake',title:'Service ticket intake',fields:[
    {key:'subject',label:'Subject',type:'text',required:true,max:200},
    {key:'reportedOn',label:'Reported on',type:'date',required:true,datePolicy:'observed'},
    {key:'reportedBy',label:'Reported by',type:'text',required:true,max:160},
    {key:'priority',label:'Priority',type:'choice',required:true,options:['routine','urgent']},
    {key:'followUpOn',label:'Follow-up date',type:'date',required:false},
    {key:'description',label:'Description',type:'textarea',required:true,max:4000}
  ],validate:values=>{
    if(typeof values.followUpOn==='string' && typeof values.reportedOn==='string' && values.followUpOn<values.reportedOn)
      return 'Follow-up date must be on or after the report date.';
  }}
];

const groups:{label:string;forms:ServiceForm[]}[]=[
  {label:'Intake',forms:intakeForms},{label:'Dispatch',forms:dispatchForms},
  {label:'Site visit',forms:siteForms},{label:'Repairs',forms:repairsForms},
  {label:'Warranty and follow-up',forms:warrantyForms},{label:'Service costing',forms:[...costingForms,...serviceOperationsForms,...materialCorrections]},
  {label:'Closeout',forms:closeoutForms}
];
export const serviceForms=groups.flatMap(({label,forms})=>forms.map(form=>({...form,group:label})));

export function publicForm({validate,summarize,...form}:ServiceForm){return form;}

export function available(form:ServiceForm,status:TicketStatus,history:ServiceEvent[]){
  return form.kind!=='intake' && (form.fromStatus??'open')===status &&
    (form.requires??[]).every(kind=>history.some(e=>e.kind===kind));
}

const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};

export function normalize(form:Pick<ServiceForm,'fields'>,input:unknown,today:string):Values{
  if(!input||typeof input!=='object'||Array.isArray(input))return invalid('Enter the fields on this form.');
  if(Object.keys(input).some(key=>!form.fields.some(f=>f.key===key)))return invalid('Unknown service form field.');
  const fields=input as Record<string,unknown>,values:Values={};
  for(const f of form.fields){
    const raw=fields[f.key];
    if(raw===undefined||raw===null||raw===''){
      if(f.required)return invalid('Enter '+f.label+'.');
      continue;
    }
    if(f.type==='integer'){
      if(typeof raw!=='number'||!Number.isSafeInteger(raw)||raw<(f.min??1)||raw>(f.max??Number.MAX_SAFE_INTEGER))
        return invalid('Enter a whole number within the allowed range for '+f.label+'.');
      values[f.key]=raw;
      continue;
    }
    if(typeof raw!=='string')return invalid('Invalid '+f.label+'.');
    const value=raw.trim();
    if(f.type==='date'){
      if(!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||
        new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value||(f.datePolicy==='observed'&&value>today))
        return invalid('Enter a valid date for '+f.label+'.');
    }else if(f.type==='time'){
      if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return invalid('Enter a 24-hour time for '+f.label+'.');
    }else if(f.type==='choice'){
      if(!f.options?.includes(value))return invalid('Choose a listed option for '+f.label+'.');
    }else if(f.type==='event-reference'||f.type==='ticket-reference'){
      if(!uuidPattern.test(value))return invalid('Select a service ticket entry for '+f.label+'.');
    }else{
      const controls=f.type==='textarea'?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/:/[\x00-\x1f\x7f]/;
      if(!value||value.length<(f.min??1)||value.length>(f.max??(f.type==='textarea'?4000:200))||controls.test(value))
        return invalid('Enter valid text for '+f.label+'.');
    }
    values[f.key]=(f.type==='event-reference'||f.type==='ticket-reference')?value.toLowerCase():value;
  }
  return values;
}

export function checkHistory(form:ServiceForm,values:Values,history:ServiceEvent[]){
  for(const f of form.fields){
    if(f.type!=='event-reference'||values[f.key]===undefined)continue;
    const target=history.find(e=>e.id===values[f.key]);
    const kinds=f.referenceKinds??(f.referenceKind?[f.referenceKind]:[]);
    if(!target||(kinds.length&&!kinds.includes(target.kind)))return invalid('Select an eligible entry from this ticket for '+f.label+'.');
  }
  const message=form.validate?.(values,history);
  if(message)return invalid(message);
}
