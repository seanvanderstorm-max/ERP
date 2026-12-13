import {proposalHash} from '../proposals/presentation.js';
import {conflict,corrupt,edition,requireEvent,type Env,type V} from './model.js';

export function frozenBasis(env:Env,ref:V){
  const event=requireEvent(env,ref,'freeze_comparison_basis');
  const {basisSha256,...reported}=event.result.basis;
  if(proposalHash(reported)!==basisSha256)return corrupt();
  return {event,basis:event.result.basis};
}
export function balanceTotal(rows:V[],side:'prior'|'current'){
  return rows.reduce((sum,row)=>sum+BigInt(row[side+'Cents']),0n);
}
export function cashOpening(env:Env,ref:V){
  const open=requireEvent(env,ref,'open_cash_bridge');
  const {basis}=frozenBasis(env,open.data.basis);
  return {open,basis};
}
export function cashMovements(basis:V){
  const buckets=new Map<string,string>(basis.classifications.map((x:V)=>[x.code,x.bucket]));
  const noncash=new Map<string,bigint>();
  for(const pair of basis.noncashPairs){
    const amount=BigInt(pair.amountCents);
    noncash.set(pair.fromCode,(noncash.get(pair.fromCode)??0n)+amount);
    noncash.set(pair.toCode,(noncash.get(pair.toCode)??0n)-amount);
  }
  const movements:V[]=[];
  for(const account of basis.rows as V[]){
    const bucket=buckets.get(account.code);
    if(!bucket||bucket==='cash')continue;
    const gross=BigInt(account.changeCents)*(account.classification==='asset'?-1n:1n);
    const excluded=noncash.get(account.code)??0n;
    const remaining=gross-excluded;
    const components=(basis.splits??[]).filter((part:V)=>part.code===account.code);
    if(bucket==='mixed'){
      if(account.classification==='equity'||!components.length||sumField(components,'cashEffectCents')!==remaining)
        return corrupt();
      for(const part of components){
        if(!['operating','investing','financing'].includes(part.bucket)||!part.reference||!part.classificationEdition)return corrupt();
        movements.push({code:account.code,label:account.label,bucket:part.bucket,cashEffectCents:part.cashEffectCents,
          grossEffectCents:part.cashEffectCents,excludedNoncashCents:'0',accountGrossEffectCents:String(gross),
          accountExcludedNoncashCents:String(excluded),component:true,reference:part.reference,classificationEdition:part.classificationEdition});
      }
    }else{
      if(components.length)return corrupt();
      movements.push({code:account.code,label:account.label,bucket,grossEffectCents:String(gross),
        excludedNoncashCents:String(excluded),cashEffectCents:String(remaining)});
    }
  }
  return movements;
}
export function sumField(rows:V[],key:string){return rows.reduce((total,row)=>total+BigInt(row[key]),0n);}
export function linked(env:Env,action:string,field:string,event:V):V{
  const match=env.history.findLast(e=>e.action===action&&e.data[field]?.sha256===event.sha256);
  if(!match)return conflict('Complete '+action.replaceAll('_',' ')+' for this edition.');
  return match;
}
export function checkedBasis(a:V,b:V){
  if(a.result.basisSha256!==b.result.basisSha256)return conflict('Choose editions from the same frozen comparison.');
}
export function flowSummary(env:Env,ref:V,bucket:string){
  const {open,basis}=cashOpening(env,ref);
  const rows=cashMovements(basis).filter(r=>r.bucket===bucket);
  return {open:edition(open),basisSha256:basis.basisSha256,rows,movementCents:String(sumField(rows,'cashEffectCents'))};
}
