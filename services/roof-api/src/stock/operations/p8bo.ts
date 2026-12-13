import {conflict} from '../count-journal.js';
import {field,pin,reference,type Definition} from './journal.js';
import {decimal,scaled} from './balance.js';
import {financialRead,moneyReview,values} from './stock-value-position.js';
import {financialCutoff} from './stock-value-math.js';
import {branchStock} from './stock-controls.js';
export const actions:Definition[]=[{phase:'P8BO',action:'review_stock_value_rollforward',title:'Review inventory quantity and value rollforwards',review:true,access:financialRead,actionGrants:moneyReview,
  fields:[field('start','First movement date','date'),field('end','Closing cutoff','date'),field('review','Rollforward review evidence','textarea')],
  async execute(env,d){
    const start=financialCutoff(d.start),end=financialCutoff(d.end);
    if(start>end)return conflict('The first movement date must be on or before the closing cutoff.');
    const stocks=await branchStock(env,end),rows=[];
    const quantities=new Map<string,{opening:bigint;increase:bigint;decrease:bigint;closing:bigint}>();
    const movements=new Map<string,{quantity:bigint;value:bigint;unit:string;carried:bigint}>();
    let open=0n,increase=0n,decrease=0n,close=0n;
    for(const stock of stocks){
      const v=await values(env,stock.stockId,end),sources=[];
      let oq=0n,iq=0n,dq=0n,ov=0n,iv=0n,dv=0n;
      for(const event of v.events){
        const e=event.result.valueEffects?.[stock.stockId]??event.result.valueEffect,q=scaled(e.quantityChange),n=BigInt(e.amountChangeCents);
        if(e.day<start){oq+=q;ov+=n;continue;}
        if(q<0n)dq-=q;else iq+=q;if(n<0n)dv-=n;else iv+=n;
        const moving=event.action==='carry_stock_movement_cost'&&event.result.toPoolId;
        const m=movements.get(event.id)??{quantity:0n,value:0n,unit:stock.unit,carried:moving?BigInt(event.result.carriedCents):0n};
        m.quantity+=q;m.value+=n;movements.set(event.id,m);
        sources.push({source:pin(event),date:e.day,quantityChange:e.quantityChange,valueChangeCents:e.amountChangeCents});
      }
      if(oq+iq-dq!==v.quantity||ov+iv-dv!==v.value)throw Error('Stock rollforward did not reconcile to its closing source.');
      const totals=quantities.get(stock.unit)??{opening:0n,increase:0n,decrease:0n,closing:0n};
      totals.opening+=oq;totals.closing+=v.quantity;quantities.set(stock.unit,totals);
      open+=ov;close+=v.value;
      rows.push({stockId:stock.stockId,itemCode:stock.itemCode,location:stock.location,bin:stock.bin,unit:stock.unit,openingQuantity:decimal(oq),increases:decimal(iq),decreases:decimal(dq),
        closingQuantity:decimal(v.quantity),openingCents:String(ov),increaseCents:String(iv),decreaseCents:String(dv),closingCents:String(v.value),quantityDifference:stock.quantityDifference,sources});
    }
    let internalTransfer=0n;
    for(const m of movements.values()){
      const q=quantities.get(m.unit)!;
      if(m.quantity<0n)q.decrease-=m.quantity;else q.increase+=m.quantity;
      if(m.value<0n)decrease-=m.value;else increase+=m.value;
      internalTransfer+=m.carried;
    }
    if(open+increase-decrease!==close)throw Error('Branch inventory value rollforward did not reconcile.');
    return {status:'reviewed',data:{start,end,review:reference(d.review)},result:{start,end,scopeBranchId:env.branchId,currency:'USD',internalTransferCents:String(internalTransfer),openingCents:String(open),increaseCents:String(increase),
      decreaseCents:String(decrease),closingCents:String(close),quantityByUnit:[...quantities].map(([unit,q])=>({unit,opening:decimal(q.opening),increase:decimal(q.increase),decrease:decimal(q.decrease),closing:decimal(q.closing)})),
      rows,summary:'Reconciled stock value and each unit of measure from opening through closing.'}};
  }}];
