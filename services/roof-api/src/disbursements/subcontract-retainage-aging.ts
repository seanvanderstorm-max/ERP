import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {ageMovements,agingDate,agingIntegrity,agingReport,type HoldMovement} from '../commercial/retainage-aging.js';
import {disbursementMember} from './service.js';

type EventRow = Record<string,any>;
type Bill = {
  billId:string; jobId:string; branchId:string; vendorId:string; vendorName:string; reference:string;
  grossHold:bigint; versions:Map<string,string>; movements:HoldMovement[];
};

function acceptedVersion(row:EventRow,kind:string) {
  const s=row.snapshot;
  if (!s||s.kind!==kind||s.id!==row.record_id||s.state!=='accepted'||s.effectiveRevision!==row.number||
      s.revision!==row.number||!s.reviewedBy||s.reviewedBy===s.preparedBy||s.reviewedBy!==row.actor||
      proposalHash(s)!==row.snapshot_sha256) return agingIntegrity();
  return s;
}

export async function subcontractRetainageAging(c:PoolClient,ctx:RequestContext,asOf:string,jobId?:string) {
  agingDate(asOf);
  const member=await disbursementMember(c,ctx,'disbursements:read');
  if (jobId!==undefined) {
    if (!uuidPattern.test(jobId)) throw new ApiError('INVALID_REQUEST',400,'Invalid aging job');
    if (!(await c.query('SELECT id FROM roof_ops.job WHERE id=$1 AND branch_id=ANY($2::uuid[])',[jobId,member.branchIds])).rowCount)
      throw new ApiError('NOT_FOUND',404,'Job unavailable');
  }
  // Pull authorized, accepted hold-bearing versions; pending bill drafts never replace these approvals.
  const billVersions=await c.query(`SELECT v.* FROM roof_ops.payable_version v
    WHERE action='accept' AND snapshot->>'kind'='bill' AND snapshot#>'{packet,calculation,subcontractRetainage}' IS NOT NULL
    AND created_at < (($1::date+1)::timestamp AT TIME ZONE 'UTC') AND snapshot#>>'{data,accountingDate}'<=$1::text
    AND snapshot#>>'{packet,source,effective,snapshot,branchId}'=ANY($2::text[])
    AND ($3::text IS NULL OR snapshot#>>'{packet,source,effective,snapshot,jobId}'=$3::text)
    ORDER BY record_id,number`,[asOf,member.branchIds,jobId?.toLowerCase()??null]);

  const bills=new Map<string,Bill>();
  for (const row of billVersions.rows) {
    const s=acceptedVersion(row,'bill'),calc=s.packet.calculation;
    const source=s.packet.source.effective.snapshot;
    const bill=bills.get(s.id)??{billId:s.id,jobId:source.jobId,branchId:source.branchId,vendorId:calc.vendorId,
      vendorName:calc.vendorName,reference:calc.reference,grossHold:0n,versions:new Map<string,string>(),movements:[] as HoldMovement[]};
    if (bill.jobId!==source.jobId||bill.branchId!==source.branchId||bill.vendorId!==calc.vendorId) return agingIntegrity();
    const hold=BigInt(calc.subcontractRetainage.heldCents),change=hold-bill.grossHold;
    if (change<0n) return agingIntegrity();
    if (change>0n) bill.movements.push({sourceId:row.id,sourceSha256:row.snapshot_sha256,
      sourceReference:calc.reference+' · revision '+row.number,heldSince:s.data.accountingDate,
      approvedAt:row.created_at.toISOString(),changeCents:String(change)});
    bill.grossHold=hold;bill.versions.set(row.id,row.snapshot_sha256);bills.set(s.id,bill);
  }
  if (bills.size) {
    const releases=await c.query(`SELECT v.* FROM roof_ops.disbursement_version v
      WHERE action='accept' AND snapshot->>'kind'='retainage_release'
      AND created_at < (($1::date+1)::timestamp AT TIME ZONE 'UTC') AND snapshot#>>'{data,releaseDate}'<=$1::text
      AND snapshot#>>'{data,billId}'=ANY($2::text[]) ORDER BY created_at,id`,[asOf,[...bills.keys()]]);
    for (const row of releases.rows) {
      const s=acceptedVersion(row,'retainage_release'),data=s.data,bill=bills.get(data.billId);
      if (!bill||bill.vendorId!==data.vendorId||bill.versions.get(data.billVersionId)!==s.packet.bill.sha256||
          s.packet.bill.versionId!==data.billVersionId||s.packet.bill.id!==data.billId) return agingIntegrity();
      bill.movements.push({sourceId:row.id,sourceSha256:row.snapshot_sha256,sourceReference:data.reference,
        heldSince:data.releaseDate,approvedAt:row.created_at.toISOString(),changeCents:String(-BigInt(data.amountCents))});
    }
  }
  const positions=[...bills.values()].map(({grossHold,versions,movements,...identity})=>{
    // PostgreSQL timestamps can fall in the same JS millisecond. Put holds before reductions on ties.
    movements.sort((a,b)=>a.approvedAt.localeCompare(b.approvedAt)||Number(a.changeCents.startsWith('-'))-Number(b.changeCents.startsWith('-'))||a.sourceId.localeCompare(b.sourceId));
    return {...identity,...ageMovements(asOf,movements)};
  });
  return {jobId:jobId??null,...agingReport('subcontractor',asOf,positions)};
}
export function getSubcontractRetainageAging(pool:Pool,ctx:RequestContext,asOf:string,jobId?:string){
  return withScope(pool,ctx,c=>subcontractRetainageAging(c,ctx,asOf,jobId),'repeatable-read');
}
