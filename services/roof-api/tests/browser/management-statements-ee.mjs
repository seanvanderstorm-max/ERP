import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {checkUnit} from './management-statements-check-unit.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({result,article})=>{
    const {statement}=result;assert.equal(statement.dimension,'department');
    const amounts=new Map(statement.groups.map(g=>[g.key,g.totals.netIncomeCents]));
    assert.equal(amounts.get('SERVICE'),'44600');assert.equal(amounts.get('INSTALL'),'-39600');assert.equal(amounts.get(null),'11000');
    assert.equal([...amounts.values()].reduce((n,v)=>n+BigInt(v),0n),16000n);
    await checkUnit(article,'Department','SERVICE','5000',['$200.00']);
    await checkUnit(article,'Department','@unassigned','4000',['$350.00']);
    return 'reported service profit of $446, installation loss of $396 and $110 unassigned, tying the signed department figures to $160 company profit.';
  });
}
