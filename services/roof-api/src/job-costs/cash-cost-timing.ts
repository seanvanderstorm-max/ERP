import type {PoolClient} from 'pg';
import type {V} from '../claims/amendment-base.js';
import type {RequestContext} from '../auth/context.js';
import {promiseAsOfPage} from '../claim-collections/promise-as-of.js';
import {collectionRead} from '../claim-collections/case-access.js';
export function incurredCosts(packet:V,cutoff:string){
 return packet.records.flatMap((r:V)=>{const s=r.effective?.snapshot;if(s?.kind!=='source'||s.data.accountingDate>cutoff)return [];
 const calc=s.packet.calculation;return [{id:r.id,versionId:r.effective.versionId,date:s.data.accountingDate,reference:s.data.reference,cents:String(BigInt(calc.direction)*BigInt(calc.totalCents)),unmatched:!s.data.issueId}];});
}
export async function cashCostTiming(c:PoolClient,now:RequestContext,job:V,packet:V,cutoff:string){
 const costs=incurredCosts(packet,cutoff);
 if(!now.grants.includes(collectionRead))return {costs,next:null,scope:'restricted'};
 let next:V|null=null,after:string|null=null;
 do{const page=await promiseAsOfPage(c,job,cutoff,'recorded_by_day','all',after,100);
 for(const {report:p} of page.items){if(!p.terms||!['due_today','open'].includes(p.status)||p.terms.expectedDate<cutoff)continue;
 const day=p.terms.expectedDate;if(!next||day<next.day)next={day,cents:'0',count:0};if(day===next.day){next.cents=String(BigInt(next.cents)+BigInt(p.remainingCents));next.count++;}}
 after=page.nextAfterId;}while(after);
 return {costs,next,scope:'available'};
}