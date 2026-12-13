import {requireGrant,uuidPattern} from '../auth/context.js';
import {current} from '../commercial/schedule.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {wipAccess,decode,day,pin,type Values,type Wire} from './review.js';

export function registerWipExport(...[app,pool,guard,context]:Wire){
  app.get('/v1/contracts/:id/commercial-wip/export',{preHandler:guard,schema:{
    params:{type:'object',required:['id'],properties:{id:{type:'string',pattern:uuidPattern.source}}}}}, async(r,reply)=>{
    const q=r.query as Values;exact(q,['cutoff']);const cutoff=day(q.cutoff),id=(r.params as {id:string}).id.toLowerCase();
    const pack=await withScope(pool,context(r),async c=>{
      const now=await wipAccess(c,context(r),'export');
      requireGrant(now,'shadow:read');requireGrant(now,'ar-shadow:read');
      const {basis}=await current(c,now,id);
      const rows=(await c.query(`SELECT e.*,s.event AS submitted,s.event_sha256 AS submission_sha FROM roof_ops.wip_review_event e
        JOIN roof_ops.wip_review_event s ON s.tenant_id=e.tenant_id AND s.entity_id=e.entity_id AND s.contract_id=e.contract_id
          AND s.kind=e.kind AND s.revision=e.previous_revision AND s.event_sha256=e.previous_sha256
        WHERE e.contract_id=$1 AND e.action='accept' AND e.event->>'cutoff'<=$2 ORDER BY e.kind,e.revision`,[id,cutoff])).rows;
      const accepted=rows.map(row=>{
        const e=decode(row);
        if(row.submitted.action!=='submit'||row.submitted.actor===e.actor||e.preparedBy===e.actor)
          throw new ApiError('WIP_INTEGRITY',503,'A WIP approval has inconsistent reviewers');
        return {...e,submission:{id:row.submitted.id,actor:row.submitted.actor,sha256:row.submission_sha,notes:row.submitted.notes}};
      });
      if(!accepted.length)throw new ApiError('WIP_EMPTY',404,'No accepted WIP records through this cutoff');
      const byId=new Map<string,Values>(),latest:Record<string,Values>={};
      for(const record of accepted as Values[]){byId.set(record.id,record);latest[record.kind]=record;}
      for(const record of accepted as Values[]){
        for(const ref of [record.result.forecast,record.result.measurement,record.result.previous].filter(Boolean)){
          const source=byId.get(ref.id);
          if(!source||source.sha256!==ref.sha256||source.contractId!==id||source.cutoff>record.cutoff)
            throw new ApiError('WIP_INTEGRITY',503,'A retained WIP source could not be verified');
        }
      }
      const exceptions=[];
      if(!latest.measurement)exceptions.push('No accepted earned review through cutoff');
      else if(latest.measurement.result.forecast.id!==latest.forecast?.id)exceptions.push('A later forecast awaits remeasurement');
      if(!latest.billing)exceptions.push('No accepted billing reconciliation through cutoff');
      else {
        if(latest.billing.result.measurement.id!==latest.measurement?.id)exceptions.push('Billing reconciliation uses an earlier earned review');
        if(latest.billing.result.exception)exceptions.push(latest.billing.result.exception);
      }
      if(latest.forecast?.result.forecastLoss)exceptions.push('The latest forecast requires loss review');
      const report={format:'roofus-wip-pack-v1',contract:basis,cutoff,currency:'USD',
        cutoffRule:'Accepted reviews currently known with an effective cutoff on or before the selected date',
        latest:Object.fromEntries(Object.entries(latest).map(([k,e])=>[k,pin(e)])),exceptions,accepted,
        bookAuthority:'QuickBooks',financialEffect:'none',postingAuthorized:false};
      return {report,sha256:proposalHash(report),generatedAt:new Date().toISOString()};
    },'repeatable-read');
    reply.header('Cache-Control','no-store').header('Content-Disposition',`attachment; filename="wip-${id}-${cutoff}.json"`);
    return pack;
  });
}
