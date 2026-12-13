import {bad,code,conflict,wording,type Env,type V} from './model.js';
import {dimensions,editable,inCalendar,unique} from './dimensions.js';

export function spread(total:string,weights:number[]):string[]{
  if(!weights.length||weights.some(w=>!Number.isSafeInteger(w)||w<0))return bad('Enter nonnegative whole weights.');
  const sum=weights.reduce((a,b)=>a+BigInt(b),0n);if(sum===0n)return bad('The weights must include a positive amount.');
  const n=BigInt(total),values=weights.map(w=>n*BigInt(w)/sum);
  const order=weights.map((w,i)=>({i,remainder:n*BigInt(w)%sum})).sort((a,b)=>a.remainder===b.remainder?a.i-b.i:a.remainder>b.remainder?-1:1);
  const leftover=n-values.reduce((a,b)=>a+b,0n);
  for(const item of order.slice(0,Number(leftover)))values[item.i]=values[item.i]!+1n;
  return values.map(String);
}
export function newLine(env:Env,d:V,kind:string,classes:string[],inherited?:V){
  editable(env);const lineCode=code(d.line),accountCode=code(d.account);
  unique(env.book.lines,'code',lineCode);
  const account=env.book.accounts.find((a:V)=>a.code===accountCode);
  if(!account||!classes.includes(account.classification))return bad('Choose a budget account with the required statement classification.');
  return {code:lineCode,label:wording(d.label,160,'a budget line name'),account:accountCode,kind,...dimensions(env,inherited??d)};
}
export function lineByCode(env:Env,v:unknown,kinds?:string[]):V{
  const key=code(v),line=env.book.lines.find((l:V)=>l.code===key);
  if(!line||kinds&&!kinds.includes(line.kind))return conflict('Choose a saved budget line of the required kind.');
  return line;
}
export function monthsInRange(env:Env,d:V,value:string):string[]{
  const from=inCalendar(env,d.fromMonth),through=inCalendar(env,d.throughMonth);
  if(from>through)return bad('The end month must follow the first month.');
  return env.book.months.map((m:string)=>m>=from&&m<=through?value:'0');
}
export function saveLine(base:V,monthlyCents:string[]){
  if(monthlyCents.length!==12||monthlyCents.some(x=>!/^(0|[1-9]\d*)$/.test(x)))return bad('A budget line needs twelve valid monthly amounts.');
  const line={...base,monthlyCents,annualCents:String(monthlyCents.reduce((a,b)=>a+BigInt(b),0n))};
  return {line};
}
