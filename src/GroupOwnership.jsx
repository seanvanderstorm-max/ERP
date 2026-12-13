import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {human} from './GroupReportingFields.jsx';
export function OwnershipField({detail,field,values,change}){
  const report=detail.history.find(e=>e.sha256===values.trial?.sha256)?.result.report;
  const {key,label}=field;
  let options=[];
  if(key==='subsidiaryId'){
    options=(report?.sourceEditions??[]).filter(r=>r.fromEntityId!==detail.workbook.entityId).map(r=>[r.fromEntityId,r.legalName]);
  }else{
    const classification=key==='investmentCode'?'asset':'equity';
    options=(report?.rows??[]).filter(r=>r.classification===classification).map(r=>[r.code,r.code+' · '+r.label]);
  }
  return <label>{label}<select aria-label={label} required value={values[key]??''} onChange={e=>change(key,e.target.value)}>
    <option value="">Choose from the selected trial balance</option>{options.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>;
}
export function OwnershipReport({detail}){
  const assessments=detail.history.filter(e=>e.action==='assess_group_ownership');
  if(!assessments.length)return null;
  const rows=assessments.map(e=>({entity:e.data.subsidiaryId,treatment:human(e.data.treatment),trial:e.data.trial.revision,reviewedAdjustment:e.data.adjustment?.revision??'—',reason:e.data.reason}));
  return <section><h3>Ownership assessments</h3><GroupTable title="Ownership assessments" rows={rows}
    columns={[['entity','Subsidiary'],['treatment','Treatment'],['trial','Trial edition'],['reviewedAdjustment','Adjustment edition'],['reason','Basis']]}/></section>;
}
