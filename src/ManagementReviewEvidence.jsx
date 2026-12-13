import React from 'react';
import {Figures} from './ReportEvidence.jsx';
import {human} from './GroupReportingFields.jsx';

export default function ManagementReviewEvidence({detail,values}){
  const pins=Object.values(values).filter(v=>v?.sha256);
  const events=detail.history.filter(e=>pins.some(pin=>pin.id===e.workbookId&&pin.sha256===e.sha256));
  if(!events.length)return null;
  return <section aria-label="Management review evidence"><h4>Review the selected edition</h4>{events.map(event=>
    <div key={event.sha256}><p>Edition {event.revision} · {human(event.action)} · {event.data.reason}</p>
      <Figures name="Selected evidence" value={event.result}/></div>)}</section>;
}
