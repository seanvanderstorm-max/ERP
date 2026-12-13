import {ApiError} from '../domain/errors.js';
import type {SectionEvent} from './forms.js';

export function allowanceBalance(history:SectionEvent[],sourceId:unknown){
  const source=history.find(e=>e.id===sourceId);
  const allowance=source?.kind==='service_allowance'?source:source?.kind==='allowance_use'?history.find(e=>e.id===source.values.allowance):null;
  if(!allowance||allowance.kind!=='service_allowance')throw new ApiError('NOT_FOUND',404,'Select an allowance or its recorded use on this section.');
  const restored=new Set(history.filter(e=>e.kind==='allowance_restore').map(e=>e.values.use));
  const used=history.filter(e=>e.kind==='allowance_use'&&e.values.allowance===allowance.id&&!restored.has(e.id))
    .reduce((sum,e)=>sum+Number(e.values.units),0);
  const authorized=Number(allowance.values.units);
  return {sourceId:source!.id,sourceSha256:source!.sha256,allowanceId:allowance.id,allowanceSha256:allowance.sha256,
    code:allowance.values.code,unit:allowance.values.unit,authorized,used,remaining:authorized-used};
}
