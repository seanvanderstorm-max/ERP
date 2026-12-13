import type {CommercialSource} from './forms.js';
import type {Values} from '../service-tickets/forms.js';
import {serviceLaborMinutes} from '../service-tickets/costing-forms.js';

export function source(history:CommercialSource[],id:string|number|undefined){
  return history.find(entry=>entry.id===id)!;
}
export function reversed(history:CommercialSource[],id:string){
  return history.some(entry=>entry.kind==='bill_line_void'&&entry.values.line===id);
}
export function rateAmount(quantity:number,rate:string|number|undefined,divisor:number){
  const denominator=BigInt(divisor);
  return ((BigInt(quantity)*BigInt(rate!)+denominator/2n)/denominator).toString();
}
export function isActiveCost(history:CommercialSource[],cost:CommercialSource){
  if(reversed(history,cost.id))return false;
  if(cost.kind==='labor_cost')return !history.some(e=>e.kind==='labor_void'&&e.values.labor===cost.values.labor);
  if(cost.kind==='part_cost')return !history.some(e=>e.kind==='part_quantity_void'&&e.values.entry===cost.values.use);
  return true;
}
export function duplicateCost(history:CommercialSource[],kind:string,key:string,value:string|number|undefined){
  return history.some(e=>e.kind===kind&&e.values[key]===value&&!reversed(history,e.id));
}
export function normalizeRef(value:unknown){return String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();}
export function measurable(history:CommercialSource[],cost:CommercialSource):{units:number;divisor:number}{
  if(cost.kind==='labor_cost'){
    const v=source(history,cost.values.labor).values;
    return {units:serviceLaborMinutes(v.startTime!,v.endTime!)!,divisor:60};
  }
  if(cost.kind==='part_cost')return {units:Number(source(history,cost.values.use).values.quantity),divisor:1};
  if(cost.kind==='travel_cost')return {units:Number(source(history,cost.values.trip).values.allocatedTenths),divisor:10};
  return {units:1,divisor:1};
}
export function pricedAmount(values:Values,history:CommercialSource[]){
  const m=measurable(history,source(history,values.cost));return rateAmount(m.units,values.rateCents,m.divisor);
}
