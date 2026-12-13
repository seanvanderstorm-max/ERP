import type {Pool} from 'pg';
import {deliveryFixture} from './delivery-fixture.js';
import {inspectionFixture} from './inspection-fixture.js';
import {contractFixture} from './contract-fixture.js';
import {takeoffFixture} from './takeoff-fixture.js';
import {takeoffCommand} from '../../src/takeoffs/service.js';
import {purchaseIssuanceFixture} from './purchase-issuance-fixture.js';
import {materialReceiptFixture} from './material-receipt-fixture.js';
import {resolutionFixture} from './resolution-fixture.js';
import {productionFixture} from './production-fixture.js';
import {fieldFixture} from './field-fixture.js';
import {completionFixture} from './completion-fixture.js';
import {costFixture} from './cost-fixture.js';
import {handoffFixture} from './handoff-fixture.js';

export async function seedBaselineParent(db:{pool:Pool;owner:Pool}, source:string){
  switch(source){
    case 'estimate': case 'proposal': await deliveryFixture(db);return;
    case 'inspection': await inspectionFixture(db);return;
    case 'delivery': {const f=await deliveryFixture(db);await f.create();return;}
    case 'contract': {const f=await contractFixture(db);await f.record();return;}
    case 'takeoff': {const f=await takeoffFixture(db);await takeoffCommand(db.pool,f.ctx,'create',f.input,'baseline-takeoff');return;}
    case 'order': await purchaseIssuanceFixture(db);return;
    case 'issue': await materialReceiptFixture(db);return;
    case 'receipt': {const f=await materialReceiptFixture(db);await f.create();return;}
    case 'case': {const f=await resolutionFixture(db);await f.createCase();return;}
    case 'plan': {const f=await productionFixture(db);await f.createPlan();return;}
    case 'field': {const f=await fieldFixture(db);await f.createField();return;}
    case 'progress': case 'punch': case 'closeout': {
      const f=await completionFixture(db);
      if(source==='closeout'){
        const p=await f.prepareCompletion();
        await f.createCompletion('closeout',f.closeoutData(p.progress.id));
      }else await f.createCompletion(source,source==='punch'?f.punchData:f.progressData);
      return;
    }
    case 'source': case 'change': case 'variance': case 'allocation': {
      const f=await costFixture(db);
      const data=source==='source'?f.sourceData:source==='variance'?f.varianceData:source==='change'?f.changeData:f.allocationData(await f.prepareCostSource());
      await f.createCost(source,data);
      return;
    }
    case 'match': case 'package': {
      const f=await handoffFixture(db),match=await f.prepareMatch();
      if(source==='package')await f.createHandoff('package',f.packageData(match));
      return;
    }
    default:throw Error('Unknown baseline fixture '+source);
  }
}
