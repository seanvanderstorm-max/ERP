import {ApiError} from '../domain/errors.js';

const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const text=(v:unknown,max:number,required=false):string=>{
 if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||(required&&!v.trim()))return invalid('Invalid observation text');
 return v.trim();
};
const date=(v:unknown,pastOnly:boolean):string=>{
 const s=text(v,10);if(!s)return s;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s+'T00:00:00Z'))||new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s||pastOnly&&s>new Date().toISOString().slice(0,10))return invalid('Invalid observation date');
 return s;
};
const keys=['title','category','status','partyRole','partyName','amountCents','fundsStage','observedDate','followUpDate','notes'];

/** Staff-reported facts only: no bank, receivable, invoice or policy assertion. */
export function collectionObservationData(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k)))return invalid('Invalid collection observation fields');
 const d=input as Record<string,unknown>;
 if(typeof d.category!=='string'||!['joint_payee','mortgage_endorsement','held_funds','depreciation','documentation','dispute','other'].includes(d.category))return invalid('Invalid collection category');
 if(typeof d.status!=='string'||!['unknown','action_needed','waiting','resolved','not_applicable'].includes(d.status))return invalid('Invalid observed status');
 if(typeof d.partyRole!=='string'||!['not_recorded','debtor','payer','joint_payee','mortgagee','carrier','other'].includes(d.partyRole))return invalid('Invalid party role');
 if(typeof d.fundsStage!=='string'||!['not_recorded','check_reported_received','deposit_reported','availability_reported','reconciliation_reported'].includes(d.fundsStage))return invalid('Invalid reported funds stage');
 if(d.amountCents!==null&&(typeof d.amountCents!=='string'||!/^(0|[1-9]\d{0,14})$/.test(d.amountCents)))return invalid('Invalid observed amount');
 return {title:text(d.title,200,true),category:d.category,status:d.status,partyRole:d.partyRole,partyName:text(d.partyName,200),amountCents:d.amountCents,fundsStage:d.fundsStage,observedDate:date(d.observedDate,true),followUpDate:date(d.followUpDate,false),notes:text(d.notes,4000)};
}
