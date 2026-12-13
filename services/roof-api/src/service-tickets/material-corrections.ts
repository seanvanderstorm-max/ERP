import type {ServiceEvent,ServiceForm} from './forms.js';

export const correctedQuantity=(history:ServiceEvent[],id:string)=>history.some(e=>e.kind==='part_quantity_void'&&e.values.entry===id);
export function remainingPickupQuantity(history:ServiceEvent[],pickup:ServiceEvent){
  const voided=new Set(history.filter(e=>e.kind==='part_quantity_void').map(e=>e.values.entry));
  const used=history.filter(e=>['part_use','part_unused'].includes(e.kind)&&e.values.pickup===pickup.id&&!voided.has(e.id))
    .reduce((sum,e)=>sum+Number(e.values.quantity),0);
  return Number(pickup.values.quantity)-used;
}
export const materialCorrections:ServiceForm[]=[{
  kind:'part_quantity_void',title:'Correct a service material quantity',requires:['pickup'],
  fields:[
    {key:'entry',label:'Incorrect installation or unused return',type:'event-reference',referenceKinds:['part_use','part_unused'],required:true},
    {key:'correctedOn',label:'Material correction date',type:'date',datePolicy:'observed',required:true},
    {key:'source',label:'Material correction evidence',type:'text',required:true},
    {key:'reason',label:'Reason for material correction',type:'textarea',required:true}
  ],
  validate(values,history){
    const original=history.find(e=>e.id===values.entry)!;
    const date=original.kind==='part_use'?original.values.usedOn:original.values.returnedOn;
    if(String(values.correctedOn)<String(date))return 'The correction date precedes the original material record.';
    if(history.some(e=>e.kind==='part_quantity_void'&&e.values.entry===original.id))return 'This material entry already has a correction.';
  },
  summarize:()=> 'Original material quantity released for a corrected entry.'
}];
