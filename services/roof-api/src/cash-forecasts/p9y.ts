import {cashCSV} from './cash-csv.js';
import {field,pin,wording,type Rule} from './model.js';

export const actions:Rule[]=[{
  phase:'P9Y',action:'request_forecast_export',title:'Prepare approved forecast CSV',grant:'finance:export',
  fields:[field('snapshot','Approved forecast for export','cash-event',['approve_forecast_snapshot']),field('reason','Export purpose','textarea')],
  async execute(env,d){
    const {contents,...result}=cashCSV(env,d.snapshot);
    return {data:{snapshot:pin(d.snapshot),reason:wording(d.reason,1500,'an export purpose')},result};
  }
}];
