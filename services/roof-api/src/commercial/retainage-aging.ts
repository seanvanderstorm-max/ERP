import {ApiError} from '../domain/errors.js';

const bands=[
  {key:'0_30',label:'0–30 days',maximum:30},
  {key:'31_60',label:'31–60 days',maximum:60},
  {key:'61_90',label:'61–90 days',maximum:90},
  {key:'91_plus',label:'91+ days',maximum:Infinity},
] as const;

const invalid=()=>new ApiError('INVALID_REQUEST',400,'Select a valid cutoff date through today (UTC)');
export function agingDate(value:unknown):string {
  if (typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'0001-01-01') throw invalid();
  const timestamp=Date.parse(value+'T00:00:00Z');
  if (!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==value||
      value>new Date().toISOString().slice(0,10)) throw invalid();
  return value;
}

export type HoldMovement={
  sourceId:string; sourceSha256:string; sourceReference:string;
  heldSince:string; approvedAt:string; changeCents:string;
};
type AgingItem=Omit<HoldMovement,'changeCents'> & {ageDays:number;bucket:string;remainingCents:string};
export const agingIntegrity=():never=>{throw new ApiError('RETAINAGE_AGING_INTEGRITY',503,'Accepted retainage history could not be reconciled');};

function bandTotals(amounts:Map<string,bigint>) {
  return bands.map(({key,label})=>({key,label,heldCents:String(amounts.get(key)??0n)}));
}

/** Reductions consume the oldest open holds at the time of approval. Source records stay intact. */
export function ageMovements(asOf:string,movements:HoldMovement[]) {
  const lots:{source:HoldMovement;open:bigint}[]=[];
  for (const source of movements) {
    const delta=BigInt(source.changeCents);
    if (delta>0n) {
      lots.push({source,open:delta});
    } else if (delta<0n) {
      let reduction=-delta;
      lots.sort((a,b)=>a.source.heldSince.localeCompare(b.source.heldSince)||a.source.approvedAt.localeCompare(b.source.approvedAt)||a.source.sourceId.localeCompare(b.source.sourceId));
      for (const lot of lots) {
        const used=reduction<lot.open?reduction:lot.open;
        lot.open-=used;reduction-=used;
        if (!reduction) break;
      }
      if (reduction) agingIntegrity();
    }
  }
  const amounts=new Map<string,bigint>();
  const items:AgingItem[]=[];
  let held=0n;
  for (const {source,open} of lots) {
    if (!open) continue;
    const ageDays=(Date.parse(asOf+'T00:00:00Z')-Date.parse(source.heldSince+'T00:00:00Z'))/86400000;
    const band=bands.find(b=>ageDays>=0&&ageDays<=b.maximum);
    if (!Number.isInteger(ageDays)||!band) return agingIntegrity();
    amounts.set(band.key,(amounts.get(band.key)??0n)+open);
    const {changeCents,...origin}=source;
    items.push({...origin,ageDays,bucket:band.key,remainingCents:String(open)});
    held+=open;
  }
  items.sort((a,b)=>a.heldSince.localeCompare(b.heldSince)||a.sourceId.localeCompare(b.sourceId));
  return {heldCents:String(held),buckets:bandTotals(amounts),items,movements};
}

export function agingReport<T extends ReturnType<typeof ageMovements>>(side:'customer'|'subcontractor',asOf:string,positions:T[]) {
  const amounts=new Map<string,bigint>();
  let held=0n;
  for (const position of positions) {
    held+=BigInt(position.heldCents);
    for (const band of position.buckets) amounts.set(band.key,(amounts.get(band.key)??0n)+BigInt(band.heldCents));
  }
  return {side,asOf,cutoffTimezone:'UTC',ageBasis:'effective_hold_date',reductions:'oldest_open_hold_first',
    totalHeldCents:String(held),buckets:bandTotals(amounts),positions,financialEffect:'none'};
}
