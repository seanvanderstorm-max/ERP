import type {PoolClient} from 'pg';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import type {Values} from './review.js';

/** Use accounting date, signed entry/reversal rows and unrounded whole cents. */
export async function journalEvidence(c:PoolClient,basis:Values,cutoff:string,side:'costs'|'billings'){
  const costs=side==='costs';
  const table=costs?'shadow_journal':'ar_shadow_journal';
  const dimensions=costs?{jobId:basis.jobId}:{jobId:basis.jobId,contractId:basis.contractId};
  const rows=(await c.query(`SELECT id,kind,source_id,source_version_id,payload,sha256 FROM roof_ops.${table}
    WHERE payload->>'accountingDate'<=$1 AND (payload->'rows') @> $2::jsonb ORDER BY id`,
    [cutoff,JSON.stringify([dimensions])])).rows;
  let total=0n;const sources=[];
  for(const j of rows){
    if(proposalHash(j.payload)!==j.sha256)throw new ApiError('WIP_INTEGRITY',503,'A source journal failed verification');
    let selected=0n;
    for(const line of j.payload.rows){
      if(line.jobId!==basis.jobId||(!costs&&line.contractId!==basis.contractId))continue;
      if(line.branchId!==basis.branchId)throw new ApiError('WIP_INTEGRITY',503,'Journal and contract branches disagree');
      if(costs?!['base','discount','freight','declared_expense_tax'].includes(line.component):line.component!=='earned_revenue')continue;
      const net=BigInt(line.debitCents)-BigInt(line.creditCents);
      selected+=costs?net:-net;
    }
    total+=selected;
    sources.push({journalId:j.id,sha256:j.sha256,kind:j.kind,accountingDate:j.payload.accountingDate,
      sourceId:j.source_id,sourceVersionId:j.source_version_id,amountCents:selected.toString()});
  }
  return {throughDate:cutoff,source:costs?'posted_job_ap_costs':'posted_contract_ar_billings',totalCents:total.toString(),sources};
}
