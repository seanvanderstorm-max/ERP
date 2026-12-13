import {materialReceiptFixture} from './material-receipt-fixture.js';
import {ops,type warehouse} from './warehouse.js';
export async function stockReceiptFixture(f:Awaited<ReturnType<typeof warehouse>>,received='10',damaged='0'){
  const receiptSource=await materialReceiptFixture(f.db);
  const data={...receiptSource.data,lines:[{...receiptSource.data.lines[0]!,received,damaged,rejected:'0'}]};
  const created=(await receiptSource.create(data)).result.record;
  await receiptSource.accept(created.id);
  const result=await f.get(ops+'/receipt-lines');
  if(result.statusCode!==200)throw Error(result.body);
  const entry=result.json().items.find((r:{id:string})=>r.id===created.id);
  const receipt={recordId:entry.id,revision:entry.revision,sha256:entry.sha256,lineKey:entry.lines[0].key};
  const stock=await f.seedStock('roof',{unit:'squares',usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'});
  const opening=await f.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Initial empty receiving rack.'});
  return {receipt,stock,opening,job:{id:receiptSource.job.id,revision:receiptSource.job.revision},receiptSource};
}
