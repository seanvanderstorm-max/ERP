import {verifyOpeningDeclaration} from './opening-evidence.js';
import {normalizedRows} from './accounts.js';
import {support} from './support.js';
import {txDay} from '../cash-forecasts/model.js';
import {bad,conflict,date,field,note,noteField,wording,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AG',action:'prepare_entity_balance',title:'Prepare an entity trial balance',scope:'either',
 fields:[field('legalName','Reporting legal name','text'),field('sourcePeriodStart','Source period starts','date'),field('asOfOn','Source period ends','date'),field('basis','Source accounting basis','select',['accrual']),field('sourceReference','Source report reference','text'),
 field('evidenceKind','Source evidence','select',['private_document','new_company_zero']),field('evidence','Private source report','document',undefined,true),field('rows','Trial balance account rows','rows'),noteField],
 async retained(env,e){if(e.data.evidence)await support(env,e.data.evidence,false);},
 async execute(env,d){const legalName=wording(d.legalName,160,'the reporting legal name'),sourcePeriodStart=date(d.sourcePeriodStart),asOfOn=date(d.asOfOn),sourceReference=wording(d.sourceReference,180,'the source balance reference');
 if(sourcePeriodStart!==env.book.periodStart||asOfOn!==env.book.periodEnd||d.basis!=='accrual')return conflict('The source period, accounting basis and group period must agree, including the start of income activity.');
 if(asOfOn>txDay())return bad('Report observed balances only through a date reached in Texas.');
 if(env.book.kind==='group'&&!env.book.calendar)return conflict('Set the common reporting calendar first.');
 const amounts=normalizedRows(d.rows);let evidence=null;
 if(d.evidenceKind==='private_document'){if(!amounts.rows.length)return bad('Enter the balances on the source report.');evidence=await support(env,d.evidence,true);}
 else if(d.evidenceKind!=='new_company_zero'||d.evidence!=null||amounts.totalDebitCents!=='0'||amounts.totalCreditCents!=='0')return bad('A new-company declaration supports only a zero trial balance.');
 verifyOpeningDeclaration(env,d.evidenceKind);
 const data={legalName,sourcePeriodStart,asOfOn,basis:'accrual',sourceReference,evidenceKind:d.evidenceKind,evidence,rows:amounts.rows,reason:note(d.reason)};
 return {data,result:{...amounts,entityId:env.ctx.entityId,legalName,currency:'USD',sourceReference,sourcePeriodStart,asOfOn,basis:'accrual'}};}}];
