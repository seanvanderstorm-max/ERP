import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,({result,detail,events})=>{
    const {report}=result;assert.equal(result.tied,true);assert.equal(report.company.netIncomeCents,'16000');
    for(const [i,key] of ['P9ED','P9EE','P9EF'].entries()){
      const source=events[key];assert.equal(report.views[i].edition.sha256,source.sha256);
      for(const acct of report.accounts){
        const total=source.result.statement.groups.flatMap(g=>g.accounts).filter(a=>a.code===acct.code).reduce((sum,a)=>sum+BigInt(a.amountCents),0n);
        assert.equal(total,BigInt(acct.amountCents));
      }
    }
    assert.equal(report.seal.sha256,detail.workbook.close.seal.sha256);
    return 'recomputed every account from the branch, department and center groups, tied all three reports to the $160 sealed company result and retained their individual editions.';
  });
}
