import type {PoolClient} from 'pg';
import {uuidPattern} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {decode as decodeWip, stageRead, wipAccess, type Values, type Wire} from '../wip/review.js';
import {certEvent} from './certification.js';
import {eventFrom} from './progress-event.js';
import {agingDate} from './retainage-aging.js';
import {current, decoded as decodeSchedule} from './schedule.js';

const definitions={
  schedule:    ['Schedule of values','Prepare the job’s schedule of values.'],
  progress:    ['Progress application','Record a progress application when work or storage is ready to report.'],
  certificate: ['Certificate for latest approved application','Review the latest approved application for certification.'],
  forecast:    ['WIP forecast','Prepare the contract forecast and document the cost policy.'],
  measurement: ['Earned work','Review eligible job costs against the approved forecast.'],
  billing:     ['WIP billing reconciliation','Compare approved earned work with the billing evidence.'],
} as const;
type Key=keyof typeof definitions;
type Evidence={revision:number;sha256:string;state:string;effectiveDate:string;recordedAt:string;amountCents:string};
type SourcePair={latest:Evidence|null;approved:Evidence|null;approvedEvent:Values|null};

// Table and date-key names are fixed by the six supported sources. Read the latest
// decision and the standing approval independently, including during an open revision.
async function evidence(c:PoolClient,table:string,dateKey:string,values:string[],condition:string,
  decode:(row:Values)=>Values,amount:(event:Values)=>string):Promise<SourcePair> {
  const filter=`FROM roof_ops.${table} WHERE contract_id=$1 AND event->>'${dateKey}'<=$2::text
    AND (event->>'createdAt')::timestamptz < (($2::date+1)::timestamp AT TIME ZONE 'UTC') ${condition}`;
  const rows=await c.query(`(SELECT * ${filter} ORDER BY revision DESC LIMIT 1)
    UNION ALL (SELECT * ${filter} AND action='accept' ORDER BY revision DESC LIMIT 1) ORDER BY revision DESC`,values);
  const events=rows.rows.map(decode);
  function pin(e:Values|undefined):Evidence|null {
    if (!e) return null;
    const cents=amount(e);
    if (typeof cents!=='string'||! /^-?(0|[1-9]\d*)$/.test(cents)||
      (e.action==='accept'&&(!e.preparedBy||e.preparedBy===e.actor))) {
      throw new ApiError('MONTH_END_INTEGRITY',503,'A month-end source could not be verified.');
    }
    return {revision:e.revision,sha256:e.sha256,state:e.state,effectiveDate:e[dateKey],recordedAt:e.createdAt,amountCents:cents};
  }
  const approved=events.find(e=>e.action==='accept');
  return {latest:pin(events[0]),approved:pin(approved),approvedEvent:approved??null};
}

export function registerMonthEndReadiness(...[app,pool,guard,context]:Wire) {
  app.get('/v1/contracts/:id/month-end-readiness',{preHandler:guard},async(request,reply)=>{
    const id=(request.params as {id:string}).id.toLowerCase();
    const query=request.query as Record<string,unknown>;
    if(!uuidPattern.test(id)||Object.keys(query).length!==1)throw new ApiError('INVALID_REQUEST',400,'Select a contract and a cutoff date.');
    const cutoff=agingDate(query.cutoff),ctx=context(request);
    const result=await withScope(pool,ctx,async c=>{
      const now=await wipAccess(c,ctx);
      stageRead(now,'measurement');stageRead(now,'billing');
      const {basis}=await current(c,now,id);
      const converted=await c.query(`SELECT 1 FROM roof_ops.contract_version WHERE id=$1 AND contract_id=$2
        AND action='convert' AND created_at < (($3::date+1)::timestamp AT TIME ZONE 'UTC')`,[basis.contractVersionId,id,cutoff]);
      if(!converted.rowCount)throw new ApiError('NOT_FOUND',404,'This job was unavailable at the selected cutoff.');
      const args=[id,cutoff];
      const schedule=await evidence(c,'commercial_schedule_event','throughDate',args,'',r=>decodeSchedule(r,basis),e=>e.scheduledTotalCents);
      const progress=await evidence(c,'commercial_progress_event','throughDate',args,'',r=>eventFrom(r,id),e=>e.retainage?.currentNetCents??e.totals.currentCents);
      const certificate=progress.approved?await evidence(c,'commercial_certificate_event','certificateDate',
        [...args,String(progress.approved.revision),progress.approved.sha256],'AND progress_revision=$3 AND progress_sha256=$4',certEvent,e=>e.certifiedCents)
        :{latest:null,approved:null,approvedEvent:null};
      const wip=(kind:string,field:string)=>evidence(c,'wip_review_event','cutoff',[...args,kind],'AND kind=$3',decodeWip,e=>e.result[field]);
      const forecast=await wip('forecast','forecastCents');
      const measurement=await wip('measurement','cumulativeEarnedCents');
      const billing=await wip('billing','billedBeforeTaxCents');
      const pairs={schedule,progress,certificate,forecast,measurement,billing};
      const guidance:Partial<Record<Key,string>>={};
      if(progress.approved&&certificate.approved&&BigInt(certificate.approved.amountCents)<BigInt(progress.approved.amountCents))
        guidance.certificate='Review the portion of this application still awaiting certification.';
      if(measurement.approvedEvent&&measurement.approvedEvent.result.forecast.sha256!==forecast.approved?.sha256)
        guidance.measurement='Remeasure earned work against the latest approved forecast.';
      if(billing.approvedEvent&&billing.approvedEvent.result.measurement.sha256!==measurement.approved?.sha256)
        guidance.billing='Reconcile billings against the latest approved earned-work review.';
      const steps=(Object.keys(definitions) as Key[]).map(key=>{
        const {latest,approved}=pairs[key], [label,firstAction]=definitions[key];
        const status=!latest?'missing':latest.state==='accepted'?'approved':'pending';
        const nextAction=status==='missing'?firstAction:status==='approved'?(guidance[key]??'Review the approved source as of this cutoff.')
          :latest?.state==='in_review'?'Await an independent decision.':latest?.state==='returned'?'Correct the returned record.':'Complete the draft and submit it for review.';
        return {key,label,status,latest,approved,nextAction};
      });
      const report={contractId:id,jobId:basis.jobId,branchId:basis.branchId,cutoff,steps,financialEffect:'none'};
      return {...report,sha256:proposalHash(report)};
    },'repeatable-read');
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
