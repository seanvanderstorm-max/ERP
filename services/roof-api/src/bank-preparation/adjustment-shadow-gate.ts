import type {PoolClient} from 'pg';
import {fail} from '../purchasing/issuance-contract.js';

/** Do not prepare a comparison that silently omits synthetic adjustment journals. */
export async function assertAdjustmentShadowNotOmitted(c:PoolClient,profileId:string,bankAccountCode:string,cutoff:string){
 const result=await c.query(`SELECT id FROM roof_ops.bank_adjustment_shadow_journal
  WHERE payload->'profile'->>'id'=$1 AND payload->>'bankAccountCode'=$2
    AND payload->>'accountingDate'<=$3 LIMIT 1`,[profileId,bankAccountCode,cutoff]);
 if(result.rowCount)fail('BANK_ADJUSTMENT_SHADOW_NOT_INCLUDED',409,'This bank control has synthetic adjustment journal activity through the cutoff. Bank comparison is unavailable until that ledger is integrated.');
}
