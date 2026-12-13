import {operationPin} from './inventory-operation-driver.mjs';
export async function openShelf(source,code,values={}){
  const stock=await source.seedStock(code,{usable:'0',damaged:'0',quarantined:'0',thirdParty:'0',...values});
  const opening=await source.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Independent opening count for '+code+'.'});
  return {stock,opening};
}
export async function identifyLot(source,opening,qty,lot='LOT-TX-18'){
  return source.save('allocate_stock_lot',{opening:operationPin(opening),lot,color:'Gray',quantity:qty,evidence:'Physical label '+lot});
}

