import {pinnedOperation} from './common.js';
import {operation,type Definition} from './journal.js';
import {pickFields,preparePick} from './picking.js';
import {jobAccess} from './reservations.js';
const action='pick_from_bin';
export const actions:Definition[]=[{
  phase:'P8AA',action,title:'Pick a reservation from a selected bin',access:jobAccess,fields:[...pickFields,operation('sourceBin','Actual pick bin','establish_opening_stock','opened')],
  async execute(env,d){const origin=await pinnedOperation(env,d.sourceBin,'establish_opening_stock','opened');return preparePick(env,d,action,origin);}
}];
