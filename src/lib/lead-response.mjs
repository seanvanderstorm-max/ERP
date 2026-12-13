export function leadResponseSummary(leads){
  const elapsed=[];
  let missing=0,invalid=0;
  for(const lead of leads){
    if(!lead.firstRecordedContactAt){missing++;continue;}
    const ms=Date.parse(lead.firstRecordedContactAt)-Date.parse(lead.createdAt);
    if(Number.isFinite(ms)&&ms>=0)elapsed.push(ms);
    else invalid++;
  }
  elapsed.sort((a,b)=>a-b);
  const n=elapsed.length,mid=Math.floor(n/2);
  const median=n===0?null:n%2?elapsed[mid]:(elapsed[mid-1]+elapsed[mid])/2;
  return {total:leads.length,measured:n,missing,invalid,medianMinutes:median===null?null:median/60000};
}
