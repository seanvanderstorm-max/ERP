import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {current,decoded as scheduleEvent} from './schedule.js';
type V=Record<string,any>;
import {eventFrom} from './progress-event.js';

export async function progressSources(c:PoolClient,ctx:RequestContext,contractId:string){
  const {basis,active}=await current(c,ctx,contractId);
  const scheduleRow=(await c.query("SELECT * FROM roof_ops.commercial_schedule_event WHERE contract_id=$1 AND action='accept' ORDER BY revision DESC LIMIT 1",[contractId])).rows[0];
  const schedule=scheduleRow?scheduleEvent(scheduleRow,basis):null;
  const select='SELECT * FROM roof_ops.commercial_progress_event WHERE contract_id=$1';
  const rows=(await c.query('('+select+" ORDER BY revision DESC LIMIT 1) UNION ALL ("+select+" AND action='accept' ORDER BY revision DESC LIMIT 1) ORDER BY revision DESC",[contractId])).rows;
  const events=rows.map(r=>eventFrom(r,contractId));
  const latest=events[0]??null,effective=events.find(e=>e.action==='accept')??null;
  return {basis,active,schedule,latest,effective};
}
