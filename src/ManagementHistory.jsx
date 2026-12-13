import React,{useState} from 'react';
import {GroupValue,human} from './GroupReportingFields.jsx';
import {Facts,Figures} from './ReportEvidence.jsx';
import LazyDetails from './LazyDetails.mjs';
import ManagementDownload from './ManagementDownload.jsx';
import OperatingUnitIncome from './OperatingUnitIncome.jsx';
import ManagementReportingContext from './ManagementReportingContext.jsx';
import ManagementCoverage from './ManagementCoverage.jsx';
import {SourceIncome} from './ManagementIncomeRows.jsx';
import {managementViews} from './management-statement-views.mjs';

export default function ManagementHistory({api,detail,forms,onFailure}){
  const [selected,select]=useState('');
  const event=detail.history.find(item=>item.sha256===selected)??detail.latest;
  const view=managementViews[event.action],result=event.result;
  const shown={...(result.set??{}),...result};
  delete shown.set;
  const rollup=event.action==='rollup_adjusted_dimensions'?result:null;
  if(rollup){delete shown.branches;delete shown.departments;}
  const adjustedCenters=event.action==='build_adjusted_centers'?result.centers:null;
  if(adjustedCenters){delete shown.centers;delete shown.rows;}
  const statement=result.statement?.groups?result.statement:null;
  if(statement)delete shown.statement;
  if(result.coverage)delete shown.coverage;
  if(result.chart)delete shown.chart;
  return <section aria-label="Statement history"><h3>Statement history</h3>
    <label>Statement edition<select value={event.sha256} onChange={e=>select(e.target.value)}>
      {detail.history.slice().reverse().map(item=><option key={item.sha256} value={item.sha256}>Edition {item.revision} · {managementViews[item.action]?.title??human(item.action)}</option>)}
    </select></label>
    <article key={event.sha256} aria-label="Statement edition result"><h3>{view?.title??human(event.action)}</h3><p>{event.data.reason}</p>
      {result.chart&&<SourceIncome chart={result.chart}/>}
      {result.coverage&&<ManagementCoverage coverage={result.coverage}/>}
      <ManagementReportingContext context={result.reportingContext??result.basis?.reportingContext??result.statement?.reportingContext??result.report?.reportingContext??result.packet?.reportingContext}/>
      {statement&&<OperatingUnitIncome {...statement}/>}
      {adjustedCenters&&<OperatingUnitIncome dimension="center" groups={adjustedCenters} company={result.company} adjusted/>}
      {rollup&&<><OperatingUnitIncome dimension="branch" groups={rollup.branches} company={rollup.company} adjusted/><OperatingUnitIncome dimension="department" groups={rollup.departments} company={rollup.company} adjusted/></>}
      <Facts facts={shown}/>{Object.entries(shown).filter(([,v])=>v&&typeof v==='object').map(([key,value])=><Figures key={key} name={key} value={value}/>)}
      <ManagementDownload {...{api,forms,onFailure,event}}/>
      <LazyDetails summary="Source edition and inputs">{()=><><GroupValue name="inputs" value={event.data}/><p className="group-hash">{event.sha256}</p></>}</LazyDetails>
    </article></section>;
}
