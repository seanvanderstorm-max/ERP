import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {field,operation,source,stockFields,pin,reference,date,type Definition} from './journal.js';
import {pinnedOperation,oneOf,unused} from './common.js';

const access=['finance:read','finance:entity'],method='moving_average',draft='propose_stock_cost_policy',approved='approve_stock_cost_policy';
export const actions:Definition[]=[
  {phase:'P8AZ',action:draft,title:'Propose an inventory cost method',access,actionGrants:['finance:write'],
    fields:[field('itemClass','Item class','text'),{...field('method','Cost method','select'),choices:[method]},
      field('effectiveDate','Effective date','date'),field('evidence','Cost policy reference','text')],
    async execute(env,d){
      const itemClass=reference(d.itemClass),classKey=stockTextKey(itemClass),effectiveDate=date(d.effectiveDate),policy=oneOf(d.method,[method]);
      return {status:'proposed',data:{itemClass,classKey,effectiveDate,method:policy,evidence:reference(d.evidence)},
        result:{summary:'Proposed moving-average cost for '+itemClass+' from '+effectiveDate+'.'}};
    }},
  {phase:'P8AZ',action:approved,title:'Approve an inventory cost method',review:true,access,actionGrants:['finance:review'],
    fields:[operation('proposal','Cost policy proposal',draft,'proposed'),field('review','Controller review','textarea')],
    async execute(env,d){
      const proposed=await pinnedOperation(env,d.proposal,draft,'proposed');
      if(proposed.actor===env.ctx.subject)return conflict('Another authorized controller must approve the cost policy.');
      const policy=proposed.data,identity=proposalHash([policy.classKey,policy.effectiveDate]);
      await unused(env,approved,identity);
      return {status:'approved',data:{proposal:pin(proposed),review:reference(d.review)},result:{identity,itemClass:policy.itemClass,classKey:policy.classKey,
        method:policy.method,effectiveDate:policy.effectiveDate,policyReference:policy.evidence,summary:'Approved moving-average cost for '+policy.itemClass+' from '+policy.effectiveDate+'.'}};
    }},
  {phase:'P8AZ',action:'classify_stock_sku',title:'Apply a cost class to a stock item',review:true,access,actionGrants:['finance:review'],
    fields:[...stockFields,operation('policy','Approved cost policy',approved,'approved'),field('effectiveDate','SKU effective date','date'),field('evidence','Classification reference','text')],
    async execute(env,d){
      const stock=await source(env,d),policy=await pinnedOperation(env,d.policy,approved,'approved'),effectiveDate=date(d.effectiveDate);
      if(effectiveDate<policy.result.effectiveDate)return conflict('The SKU classification cannot precede its cost policy.');
      const itemKey=stockTextKey(stock.data.itemCode),identity=proposalHash([itemKey,effectiveDate]);
      await unused(env,'classify_stock_sku',identity);
      return {stockId:stock.stockId,status:'classified',data:{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,policy:pin(policy),effectiveDate,evidence:reference(d.evidence)},
        result:{identity,itemKey,itemCode:stock.data.itemCode,itemClass:policy.result.itemClass,method:policy.result.method,effectiveDate,
          summary:stock.data.itemCode+' uses '+policy.result.itemClass+' from '+effectiveDate+'.'}};
    }}
];
