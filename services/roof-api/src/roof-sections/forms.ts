import {currentWarrantyDateProblem,warrantyClaimId} from './warranty-claims.js';
import {ApiError} from '../domain/errors.js';
import {type ServiceField,type Values} from '../service-tickets/forms.js';
import {sectionActions} from './actions.js';

export type {Values,ServiceField};
export type SectionEvent={
  id:string;sectionId:string;jobId:string;kind:string;revision:number;previousSha256:string|null;
  values:Values;actor:string;createdAt:string;summary?:string;sha256:string;
};
export type SectionForm={
  kind:string;title:string;group?:string;fields:ServiceField[];requires?:string[];
  validate?:(values:Values,history:SectionEvent[])=>string|void;
  summarize?:(values:Values,history:SectionEvent[])=>string;
};
const registration:SectionForm={kind:'register',title:'Register roof section',group:'Property',fields:[
  {key:'name',label:'Section name',type:'text',required:true,max:160},
  {key:'location',label:'Location on property',type:'text',required:true,max:200},
  {key:'roofSystem',label:'Roof system',type:'text',required:true,max:200},
  {key:'description',label:'Section description',type:'textarea',required:false,max:4000}
]};
export const sectionForms=[registration,...sectionActions];
export function publicSectionForm({validate,summarize,...form}:SectionForm){return form;}
export function sectionForm(kind:string){
  const form=sectionForms.find(f=>f.kind===kind);
  if(!form)throw new ApiError('NOT_FOUND',404,'Roof section action not found.');
  return form;
}
export function canRecord(form:SectionForm,events:SectionEvent[]){
  return form.kind!=='register'&&events.every(e=>e.kind!=='retire')&&(form.requires??[]).every(kind=>events.some(e=>e.kind===kind));
}
export function checkSectionFields(form:SectionForm,values:Values,events:SectionEvent[]){
  for(const field of form.fields){
    if(field.type!=='event-reference'||values[field.key]===undefined)continue;
    const referenced=events.find(e=>e.id===values[field.key]);
    const kinds=field.referenceKinds??(field.referenceKind?[field.referenceKind]:[]);
    if(!referenced||(kinds.length&&!kinds.includes(referenced.kind)))
      throw new ApiError('INVALID_REQUEST',400,'Select an eligible entry from this roof section for '+field.label+'.');
  }
  if(form.kind!=='claim_closeout'){
    const claim=warrantyClaimId(form.kind,values,new Map(events.map(e=>[e.id,e])));
    if(claim&&events.findLast(e=>e.kind==='claim_closeout'&&e.values.claim===claim)?.values.state==='Close')
      throw new ApiError('INVALID_REQUEST',400,'Reopen this claim before recording additional claim activity.');
  }
  const message=currentWarrantyDateProblem(form.kind,values,events)??form.validate?.(values,events);
  if(message)throw new ApiError('INVALID_REQUEST',400,message);
}
