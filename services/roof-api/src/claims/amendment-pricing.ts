import {exact} from '../estimates/calculation.js';
import {validWorksheetKey} from './scope-location.js';
import {bad,conflict,headPin,id,positive,sha,wording,type V} from './amendment-base.js';

export type Allocation={linkId:string;code:string;amountCents:string};
export type Reservation=Allocation|{scenarios:Allocation[][]};
type Item={code:string;label:string;kind:'addition'|'deduction'|'alternate';amountCents:string;sourceAllocation?:Allocation};
export type Price={items:Item[];note:string};
const positiveMoney=(v:unknown)=>typeof v==='string'&&/^[1-9]\d{0,14}$/.test(v);
function items(input:unknown):Item[]{
  if(!Array.isArray(input)||!input.length)return bad('Enter at least one amendment price item.');
  const seen=new Set<string>();
  return input.map(row=>{
    const keys=['code','label','kind','amountCents'];exact(row,[...keys,'sourceAllocation'],keys);
    if(typeof row.code!=='string'||!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(row.code)||seen.has(row.code)||
      !['addition','deduction','alternate'].includes(row.kind)||!positiveMoney(row.amountCents))return bad('Enter distinct uppercase item codes and positive amounts in whole cents.');
    seen.add(row.code);let sourceAllocation:Allocation|undefined;
    if(Object.hasOwn(row,'sourceAllocation')){
      const a=row.sourceAllocation;exact(a,['linkId','code','amountCents']);
      if(row.kind!=='addition'||!validWorksheetKey(a.code)||!positiveMoney(a.amountCents)||BigInt(a.amountCents)>BigInt(row.amountCents))
        return bad('Only an addition can reserve a positive amount up to its own price.');
      sourceAllocation={linkId:id(a.linkId),code:a.code,amountCents:a.amountCents};
    }
    return {code:row.code,label:wording(row.label,200,'the price item label'),kind:row.kind,amountCents:row.amountCents,...(sourceAllocation?{sourceAllocation}:{})};
  });
}
export function priceInput(p:V){
  const keys=['expectedRevision','expectedSha256','items','note'];exact(p,[...keys,'acceptedCounter'],keys);
  if(Object.hasOwn(p,'acceptedCounter')){
    exact(p.acceptedCounter,['decisionRevision','decisionSha256']);
    if(!positive(p.acceptedCounter.decisionRevision)||!sha(p.acceptedCounter.decisionSha256))return bad('Choose the accepted counteroffer and its decision checksum.');
  }
  return {...headPin(p),items:items(p.items),note:wording(p.note,500,'the price revision note'),...(p.acceptedCounter?{acceptedCounter:p.acceptedCounter as {decisionRevision:number;decisionSha256:string}}:{})};
}
export function acceptedTerms(d:V|null){
  return d?.action==='accept_counter_terms'?{decisionRevision:d.revision,decisionSha256:d.sha256,counteroffer:d.counteroffer,counterTerms:d.counterTerms,proposedNetCents:d.proposedNetCents}:null;
}
function exposure(entries:Iterable<{code:string;amount:bigint}>){
  const exact=new Map<string,bigint>(),groups=new Map<string,bigint>();
  for(const {code,amount} of entries){
    const group=code.split('@')[0]!;
    exact.set(code,(exact.get(code)??0n)+amount);groups.set(group,(groups.get(group)??0n)+amount);
  }
  // An older code without a location covers every location of that code.
  return (code:string)=>code.includes('@')?(exact.get(code)??0n)+(exact.get(code.split('@')[0]!)??0n):(groups.get(code)??0n);
}
export function priceCandidates(edition:V,other:Reservation[]){
  const direct:Allocation[]=[],competing:ReturnType<typeof exposure>[][]=[];
  const indexed=(allocations:Allocation[])=>exposure(allocations.map(a=>({code:a.code,amount:BigInt(a.amountCents)})));
  for(const value of other)if('scenarios' in value)competing.push(value.scenarios.map(indexed));else direct.push(value);
  const committed=indexed(direct);
  return (edition.report.coverage.activeLines as V[]).map(line=>{
    let reserved=committed(line.code);
    for(const scenarios of competing){
      let maximum=0n;for(const amountAt of scenarios){const amount=amountAt(line.code);if(amount>maximum)maximum=amount;}
      reserved+=maximum;
    }
    const available=BigInt(line.amountCents)-reserved;
    return {linkId:line.linkId as string,code:line.code as string,description:line.description as string,sourceCents:line.amountCents as string,
      committedElsewhereCents:String(reserved),availableCents:String(available>0n?available:0n)};
  });
}
export function priced(edition:V,price:Price,other:Reservation[]){
  const candidates=priceCandidates(edition,other),byId=new Map(candidates.map(line=>[JSON.stringify([line.linkId,line.code]),line]));
  const used=new Map<string,{code:string;amount:bigint;available:bigint}>();let additions=0n,deductions=0n,alternates=0n;
  for(const item of price.items){
    const amount=BigInt(item.amountCents);
    if(item.kind==='addition')additions+=amount;else if(item.kind==='deduction')deductions+=amount;else alternates+=amount;
    const a=item.sourceAllocation;if(!a)continue;
    const key=JSON.stringify([a.linkId,a.code]),source=byId.get(key);
    if(!source)return bad('Select a source line from this amendment’s saved supplement edition.');
    const amountUsed=(used.get(key)?.amount??0n)+BigInt(a.amountCents);
    used.set(key,{code:a.code,amount:amountUsed,available:BigInt(source.availableCents)});
  }
  const committed=exposure(used.values());
  for(const source of used.values())if(committed(source.code)>source.available)return conflict('The additions exceed the remaining amount on a selected source line.');
  if([additions,deductions,alternates].some(n=>n>999999999999999n))return bad('Each price category supports up to 15 digits in whole cents.');
  return {items:price.items,totals:{additionsCents:String(additions),deductionsCents:String(deductions),alternatesCents:String(alternates),netChangeCents:String(additions-deductions)},note:price.note};
}
