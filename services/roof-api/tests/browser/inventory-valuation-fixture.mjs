import {operationPin} from './inventory-operation-driver.mjs';

export const stockPin=stock=>({stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256});

export async function classifiedOpening(source,code='P8-VALUED',qty='10'){
  const stock=await source.seedStock(code,{usable:qty,damaged:'0',quarantined:'0',thirdParty:'0'});
  const opening=await source.save('establish_opening_stock',{...stockPin(stock),reason:'Reviewed opening inventory sheet.'});
  const proposal=await source.save('propose_stock_cost_policy',{itemClass:'Sheet-'+code,method:'moving_average',effectiveDate:'2026-01-01',evidence:'Synthetic approved book convention.'});
  const approved=await source.save('approve_stock_cost_policy',{proposal:operationPin(proposal),review:'Verified class and effective start.'},'reviewer');
  const classification=await source.save('classify_stock_sku',{...stockPin(stock),policy:operationPin(approved),effectiveDate:'2026-01-01',evidence:'Mapping supported by the tested materials catalog.'},'reviewer');
  return {stock,opening,classification};
}
export async function valuedOpening(source,code,qty='10',amountCents='100000'){
  const root=await classifiedOpening(source,code,qty);
  const valuation=await source.save('value_opening_stock',{opening:operationPin(root.opening),classification:operationPin(root.classification),supportedQuantity:qty,amountCents,evidence:'Synthetic reviewed opening valuation.'},'reviewer');
  return {...root,valuation};
}

