import {bad,date as calendarDate} from '../../claims/amendment-base.js';
import {scaled} from './balance.js';

export function financialCutoff(value:unknown,now=new Date().toISOString()){
  const day=calendarDate(value);
  if(day>now.slice(0,10))return bad('Choose a reporting cutoff through the current UTC date.');
  return day;
}

export function cents(input:unknown):bigint{
  if(typeof input!=='string'||!/^(0|[1-9]\d{0,16})$/.test(input))return bad('Enter a nonnegative US dollar amount with up to two decimal places.');
  return BigInt(input);
}
export function stockUnits(value:string):bigint{
  const quantity=scaled(value);
  if(quantity<0n)return bad('Choose a nonnegative stock quantity.');
  return quantity;
}
export function roundedRatio(numerator:bigint,denominator:bigint){
  if(denominator<=0n)return bad('The allocation base must be positive.');
  const absolute=numerator<0n?-numerator:numerator;
  const rounded=(2n*absolute+denominator)/(2n*denominator);
  return numerator<0n?-rounded:rounded;
}
export function proportionalSlice(total:bigint,originalUnits:bigint,alreadyUsed:bigint,take:bigint){
  if(originalUnits<=0n||alreadyUsed<0n||take<=0n||alreadyUsed+take>originalUnits)return bad('This quantity exceeds the remaining source quantity.');
  // Difference of cumulative shares guarantees that the last use consumes the final cent.
  return roundedRatio(total*(alreadyUsed+take),originalUnits)-roundedRatio(total*alreadyUsed,originalUnits);
}
export function weightedSplit(total:bigint,rows:{key:string;weight:bigint}[]){
  if(!rows.length||rows.some(r=>r.weight<=0n)||new Set(rows.map(r=>r.key)).size!==rows.length)return bad('Enter distinct allocation lines with positive weights.');
  const absolute=total<0n?-total:total,base=rows.reduce((sum,row)=>sum+row.weight,0n);
  const parts=rows.map(row=>({key:row.key,amount:absolute*row.weight/base,remainder:absolute*row.weight%base}));
  const remaining=absolute-parts.reduce((sum,row)=>sum+row.amount,0n);
  const priority=[...parts].sort((a,b)=>a.remainder===b.remainder?(a.key<b.key?-1:1):a.remainder>b.remainder?-1:1);
  for(let i=0;i<Number(remaining);i++)priority[i]!.amount++;
  return Object.fromEntries(parts.map(row=>[row.key,String(total<0n?-row.amount:row.amount)]));
}
export function equalMonthSchedule(total:bigint,months:number){
  if(!Number.isInteger(months)||months<1||months>1200)return bad('Select a schedule of one to 1,200 months.');
  const periods=BigInt(months);
  return Array.from({length:months},(_,i)=>proportionalSlice(total,periods,BigInt(i),1n));
}
