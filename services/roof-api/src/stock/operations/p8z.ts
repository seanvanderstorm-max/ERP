import {date,field,type Definition} from './journal.js';
import {jobSource} from './p8n.js';
import {cursor,reservationReport} from './pick-report.js';
import {jobAccess} from './reservations.js';
import {singlePick} from './picking.js';
export const actions:Definition[]=[singlePick,{
  phase:'P8Z',action:'build_job_pick_list',title:'Build a job pick list',access:jobAccess,
  fields:[field('jobId','Pick-list job','job'),field('cutoff','Pick cutoff','date'),field('afterId','Continue after record (optional)','cursor')],
  async execute(env,d){
    const job=await jobSource(env,d.jobId),day=date(d.cutoff),after=cursor(d.afterId),report=await reservationReport(env,day,after,100,job.id);
    return {status:'prepared',data:{jobId:{id:job.id,revision:job.revision},cutoff:day,afterId:after},result:{...report,jobId:job.id,jobNumber:job.number,
      summary:report.rows.length+' outstanding pick lines for '+job.number+'.'}};
  }
}];
