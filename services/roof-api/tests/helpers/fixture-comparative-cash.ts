import {comparativePin,comparativeFixture} from './fixture-comparative.js';
import {seedComparison} from './fixture-comparative-path.js';
import type {V} from '../../src/comparative-statements/model.js';
type Fixture=Awaited<ReturnType<typeof comparativeFixture>>;
export async function seedComparativeCash(f:Fixture,phase:string){
  const source=await seedComparison(f,'through_CZ');
  const events:Record<string,V>=source.events;
  let head:V=source.head!;
  const steps=[
    ['DA','open_cash_bridge','basis','CZ'],['DB','calculate_operating_cash','opening','DA'],
    ['DC','calculate_investing_cash','opening','DA'],['DD','calculate_financing_cash','opening','DA'],
    ['DE','disclose_noncash_activity','opening','DA'],['DF','reconcile_closing_cash','opening','DA'],
    ['DG','open_equity_bridge','basis','CZ'],['DH','explain_equity_movement','opening','DG'],
    ['DI','reconcile_closing_equity','movement','DH'],['DJ','check_statement_ties','cash','DF'],
    ['DK','annotate_comparison','checks','DJ'],['DL','approve_comparative_packet','checks','DJ'],
    ['DM','export_comparative_csv','approval','DL'],['DN','archive_comparative_packet','approval','DL']
  ] as const;
  for(const [suffix,action,field,dependency] of steps){
    const label='P9'+suffix,data:V={[field]:comparativePin(events['P9'+dependency]!),reason:'Compare January and February native close evidence.'};
    if(suffix==='DD')Object.assign(data,{signedCapitalCents:'4000',capitalReference:'February owner deposit and capital statement'});
    if(suffix==='DJ')data.equity=comparativePin(events.P9DI!);
    if(suffix==='DK')data.commentary='=Operating cash increased after a documented owner deposit and equipment purchase.';
    const actor=suffix==='DL'?'reviewer':'admin';
    if(label===phase)return {head,action,data,actor,events};
    head=await f.saveComparison(action,data,head,actor);events[label]=head;
  }
  throw Error('Unsupported comparative cash fixture '+phase);
}
