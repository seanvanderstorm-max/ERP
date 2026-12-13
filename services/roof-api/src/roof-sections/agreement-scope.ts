import type {SectionEvent} from './forms.js';

export const agreementVersions=['agreement_start','agreement_change','agreement_renew'];
export const sameText=(a:unknown,b:unknown)=>String(a??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()===String(b??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
export const entry=(history:SectionEvent[],id:unknown)=>history.find(e=>e.id===id)!;
export const related=(history:SectionEvent[],kind:string,key:string,id:unknown)=>history.filter(e=>e.kind===kind&&e.values[key]===id);
export const latest=(history:SectionEvent[],kind:string,key:string,id:unknown)=>history.findLast(e=>e.kind===kind&&e.values[key]===id);
export function agreementTerm(history:SectionEvent[],version:SectionEvent){
  const terms=version.kind==='agreement_start'?entry(history,version.values.agreement):version;
  const versions=history.filter(e=>agreementVersions.includes(e.kind)&&e.values.agreement===version.values.agreement);
  const end=latest(history,'agreement_end','agreement',version.values.agreement);
  return {terms,versions,end};
}
export function termCovers(history:SectionEvent[],version:SectionEvent,on:unknown){
  const date=String(on),{terms,versions,end}=agreementTerm(history,version);
  const governing=versions.findLast(e=>String((e.kind==='agreement_start'?entry(history,e.values.agreement):e).values.startsOn)<=date);
  return governing?.id===version.id&&date>=String(version.values.authorizedOn)&&date<=String(terms.values.endsOn)&&(!end||date<String(end.values.endedOn));
}
export function openBooking(history:SectionEvent[],visit:SectionEvent){
  const version=entry(history,visit.values.version),latestBooking=latest(history,'visit_rebook','visit',visit.id)??visit;
  if(agreementTerm(history,version).end||!termCovers(history,version,latestBooking.values.dueOn)||
     history.some(e=>['visit_done','visit_missed'].includes(e.kind)&&e.values.visit===visit.id))return null;
  return latestBooking;
}
