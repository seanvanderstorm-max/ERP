import {centsToDollars,dollarsToCents} from './supplement-format.mjs';

export const cents=value=>typeof value==='string'&&/^(0|[1-9]\d{0,17})$/.test(value);
export const money=value=>'$'+centsToDollars(String(value));
const stored=line=>line.storedCents??'0';
const installed=line=>line.installedCents??line.acceptedCents;

export function validSources(lines){
  return Array.isArray(lines)&&lines.every(l=>{
    if(!cents(l?.acceptedCents))return false;
    if(!('storedCents' in l)&&!('installedCents' in l))return true;
    return cents(l.installedCents)&&cents(l.storedCents)&&BigInt(l.installedCents)+BigInt(l.storedCents)===BigInt(l.acceptedCents);
  });
}

export function mappingInputs(mapping){
  if(!cents(mapping?.amountCents)||mapping.amountCents==='0'||
     ('storedCents' in mapping&&!cents(mapping.storedCents)))return null;
  const stock=BigInt(stored(mapping)),gross=BigInt(mapping.amountCents);
  if(stock>gross)return null;
  return {fromKey:mapping.fromKey,toKey:mapping.toKey,amount:centsToDollars(String(gross-stock)),storage:centsToDollars(String(stock))};
}

function inputCents(value){
  try{const n=dollarsToCents(value||'0');return cents(n)?BigInt(n):null;}catch{return null;}
}

export function assessAllocations(source,target,rows){
  const opening=lines=>new Map(lines.map(l=>[l.key,{installed:0n,stored:0n}]));
  const sent=opening(source),received=opening(target),seen=new Set(),mappings=[];
  const withStorage=source.some(l=>stored(l)!=='0');
  let issue='';
  for(const row of rows){
    const from=sent.get(row.fromKey),to=received.get(row.toKey);
    if(!from||!to){issue='Choose a destination for each allocation.';continue;}
    const work=inputCents(row.amount),stock=inputCents(row.storage);
    if(work===null||stock===null||work+stock===0n){
      issue=withStorage?'Enter a positive installed or stored amount for each allocation.':'Enter a positive dollar amount for each allocation.';continue;
    }
    const pair=JSON.stringify([row.fromKey,row.toKey]);
    if(seen.has(pair))issue='Combine duplicate allocations between the same two work items.';
    seen.add(pair);
    for(const balance of [from,to]){balance.installed+=work;balance.stored+=stock;}
    const mapping={fromKey:row.fromKey,toKey:row.toKey,amountCents:String(work+stock)};
    if(withStorage)mapping.storedCents=String(stock);
    mappings.push(mapping);
  }
  for(const line of source){
    const allocated=sent.get(line.key);
    if(!issue&&allocated.installed!==BigInt(installed(line))){
      issue='Assign exactly '+money(installed(line))+(withStorage?' of installed work':'')+' from '+line.key+'.';
    }
    if(!issue&&allocated.stored!==BigInt(stored(line)))issue='Assign exactly '+money(stored(line))+' of stored materials from '+line.key+'.';
  }
  for(const line of target){
    const allocated=received.get(line.key);
    if(allocated.installed+allocated.stored>BigInt(line.scheduledCents))issue='Allocations exceed the revised value for '+line.key+'.';
  }
  return {sent,received,mappings,issue,withStorage};
}
