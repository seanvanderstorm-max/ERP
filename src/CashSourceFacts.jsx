import React from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {words} from './CashForecastFields.jsx';

export default function CashSourceFacts({row}){
  const facts=Object.entries(row).filter(([k,v])=>!['id','label','pin','jobId','sha256','tenantId','entityId'].includes(k)&&
    v!=null&&['string','number','boolean'].includes(typeof v));
  return <section aria-label="Selected forecast source"><h4>{row.label}</h4>
    <dl className="cash-values">{facts.map(([k,v])=><React.Fragment key={k}><dt>{words(k).replace(/ cents$/i,'')}</dt>
      <dd>{/Cents$/.test(k)?showCents(v):String(v)}</dd></React.Fragment>)}
      {Object.entries(row.pin??{}).filter(([k])=>/revision|versionId|sha256/i.test(k)).map(([k,v])=>
        <React.Fragment key={'pin-'+k}><dt>{words(k)}</dt><dd>{String(v)}</dd></React.Fragment>)}</dl></section>;
}
