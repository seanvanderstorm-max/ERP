import {proposalHash} from '../../src/proposals/presentation.js';
import {additionalPayableReadiness} from './payable-fixture.js';
import type {supplierStockFixture} from './warehouse-value-finance.js';
import type {warehouse} from './warehouse.js';

export async function acceptedInventoryCredit(f:Awaited<ReturnType<typeof warehouse>>,stock:Awaited<ReturnType<typeof supplierStockFixture>>){
  const {native:n,document}=stock,extra=await additionalPayableReadiness(n,f.db,true);
  const base=n.payableData({id:document.data.taxPolicyId,versionId:document.data.taxPolicyVersionId});
  const draft=(await n.createPayable('credit',{...base,title:'Accepted credit for this source',sourceId:extra.source.id,sourceVersionId:extra.source.versionId,
    allocationIds:[extra.allocation.id],readiness:[{readinessId:extra.readiness.id,readinessVersionId:extra.readiness.versionId}],dueDate:null},'stock-native-credit')).result.record;
  await n.acceptPayable(draft.id);
  const credit=(await n.getPayable(draft.id)).effectiveRecord,line=credit.packet.calculation.lines[0];
  return {recordId:credit.id,revision:credit.revision,sha256:proposalHash(credit),allocationId:line.allocationId,lineKey:line.key};
}
