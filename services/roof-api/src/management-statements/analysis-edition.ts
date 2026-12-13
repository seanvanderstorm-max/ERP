import {edition,requireEvent,type Env,type V} from './model.js';

export function managementEdition(env:Env,event:V){
  const analysis=requireEvent(env,event,'open_management_analysis');
  const source=requireEvent(env,analysis.data.statement,'reconcile_management_views');
  return {analysis,source,report:source.result.report as V};
}
export function pinnedAnalysis(event:V){return {analysis:edition(event),analysisLabel:event.data.label};}
