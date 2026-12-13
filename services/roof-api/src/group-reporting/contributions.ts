import {proposalHash} from '../proposals/presentation.js';
import {roster} from './roster.js';
import {normalizedRows} from './accounts.js';
import {corrupt,type Env,type V} from './model.js';
export function contributions(env:Env){
 const members=roster(env),sourceEditions:V[]=[],issues:V[]=[],mappings:V[]=env.book.mappings??[],accounts:V[]=env.book.accounts??[];
 if(!env.book.calendar)issues.push({code:'missing_calendar',detail:'The common reporting calendar is missing.'});
 for(const m of members){if(m.status!=='accepted'){issues.push({code:'pending_invitation',entityId:m.entityId,detail:m.label+' has not accepted its invitation.'});continue;}
   const candidates=env.incoming.filter(msg=>msg.kind==='balance_package'&&msg.fromEntityId===m.entityId&&msg.fromWorkbookId===m.workbookId&&msg.toWorkbookId===env.workbookId);
   const latest=candidates.at(-1);if(!latest){issues.push({code:'missing_balance',entityId:m.entityId,detail:m.label+' has not released a certified balance.'});continue;}
   const d=latest.payload,amounts=normalizedRows(d.rows);
   if(amounts.totalDebitCents!==d.totalDebitCents||amounts.totalCreditCents!==d.totalCreditCents||latest.fromWorkbookId!==d.balance.id||d.balance.id!==d.certification.id||d.balance.revision>=d.certification.revision||d.certification.revision>=latest.sourceEvent.revision)return corrupt();
   if(d.sourcePeriodStart!==env.book.periodStart||d.asOfOn!==env.book.periodEnd||d.currency!=='USD'||d.basis!=='accrual')issues.push({code:'period_mismatch',entityId:m.entityId,detail:'Published report period, currency or basis differs.'});
   for(const line of amounts.rows){const map=mappings.find(map=>map.entityId===m.entityId&&map.localCode===line.code);
     if(!map||!accounts.some(a=>a.code===map.groupCode))issues.push({code:'unmapped_account',entityId:m.entityId,localCode:line.code,detail:line.code+' requires a group account mapping.'});}
   sourceEditions.push({id:latest.id,sha256:latest.sha256,fromEntityId:m.entityId,fromWorkbookId:m.workbookId,sourceEvent:latest.sourceEvent,...d});}
 const result={members,sourceEditions,issues,ready:issues.length===0};
 return {...result,coverageSha256:proposalHash({members,sourceEditions:sourceEditions.map(x=>x.sha256),issues,mappings,accounts,calendar:env.book.calendar??null})};}
