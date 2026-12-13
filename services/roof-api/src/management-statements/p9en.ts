import {proposalHash} from '../proposals/presentation.js';
import {currentCenters,unitRows} from './adjusted-view.js';
import {edition,note,rule,type V} from './model.js';
export const actions=[rule('P9EN',(env,d)=>{
  const {snapshot,report}=currentCenters(env,d.centers),view=snapshot.result;
  const units=(items:V[],key:string)=>[...items.map(i=>({key:i[key] as string|null,label:String(i.label)})),{key:null,label:'Unassigned'}];
  const branches=unitRows(view.rows,'branchId',units(report.branches,'id')),departments=unitRows(view.rows,'department',units(report.departments,'code'));
  const result={analysis:view.analysis,analysisLabel:view.analysisLabel,workflowSha256:view.workflowSha256,viewSha256:view.viewSha256,company:view.company,branches,departments};
  return {data:{centers:edition(snapshot),reason:note(d.reason)},result:{...result,rollupSha256:proposalHash(result)}};
})];
