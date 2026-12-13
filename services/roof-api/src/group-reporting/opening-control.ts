import {code} from './accounts.js';
import {bad,cents,conflict,edition,eventField,exact,field,historical,note,noteField,wording,type Env,type Rule,type V} from './model.js';
export function certifiedOpening(env:Env,ref:V){
 const cert=historical(env,ref,'certify_entity_balance'),source=historical(env,cert.data.balance,'prepare_entity_balance');
 if(source.sha256!==env.history.findLast(e=>e.action==='prepare_entity_balance')?.sha256||cert.actor===source.actor)return conflict('Select the current independently certified trial balance.');
 return {source,cert,zero:source.data.evidenceKind==='new_company_zero'};
}
export function partyOpening(phase:string,action:string,title:string,side:'receivable'|'payable'):Rule{
 const primary=side==='receivable'?'invoice':'bill';
 return {phase,action,title,scope:'either',fields:[eventField('certification','Certified opening balance','certify_entity_balance'),field('accountCode','Opening control account','text',undefined,true),field('items','Outstanding references','opening_items',undefined,true),noteField],
 async execute(env,d){const {source,cert,zero}=certifiedOpening(env,d.certification);
 const account=d.accountCode?code(d.accountCode):null,items=d.items??[];if(!Array.isArray(items))return bad('Enter itemized source references.');
 const row=source.data.rows.find((r:V)=>r.code===account);
 if(zero&&(items.length||account))return bad('A signed zero declaration has no outstanding items or control account.');
 if(!zero&&(!row||!items.length))return bad('Choose the certified control account and enter its supporting items.');
 const keys=new Set<string>(),lines=items.map((v:V)=>{exact(v,['party','reference','kind','amountCents']);const party=wording(v.party,160,'the party'),reference=wording(v.reference,160,'the source reference'),amountCents=cents(v.amountCents);
 if(![primary,'credit'].includes(v.kind)||amountCents==='0')return bad('Choose a valid item kind and positive amount.');
 const key=JSON.stringify([party.toLowerCase(),v.kind,reference.toLowerCase()]);if(keys.has(key))return bad('Each party and source reference may appear only once per kind.');keys.add(key);return {party,reference,amountCents,kind:v.kind};});
 const supported=lines.reduce((sum:bigint,l:V)=>sum+(l.kind===primary?1n:-1n)*BigInt(l.amountCents),0n),expected=row?(BigInt(row.debitCents)-BigInt(row.creditCents))*(side==='receivable'?1n:-1n):0n;
 if(supported!==expected)return conflict('The outstanding references must tie to the certified control amount.');
 return {data:{certification:edition(cert),accountCode:account,items:lines,reason:note(d.reason)},result:{side,asOf:source.data.asOfOn,sourceReference:source.data.sourceReference,balance:edition(source),certifiedBy:cert.actor,preparedBy:source.actor,signedZero:zero,controlCents:String(expected),supportedCents:String(supported),itemCount:lines.length,financialEffect:'none'}};}};
}
export const payableOpening=partyOpening('P9IJ','prepare_opening_payables','Prepare opening payables control','payable');
export const receivableOpening=partyOpening('P9II','prepare_opening_receivables','Prepare opening receivables control','receivable');
