import React, {useEffect, useRef, useState} from 'react';
import {compareWorksheets} from './worksheetComparison.mjs';

const display = value => value === null ? 'No observations' : value.toLocaleString();

import WorksheetRecordTrace from './WorksheetRecordTrace.jsx';

export default function WeeklyWorksheetCheck(props) {
  const {api, onFailure, base, measure, day, minutes, file} = props;
  const [result, setResult] = useState(null);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function check(event) {
    pending.current?.abort();
    const saved = event.target.files?.[0];
    event.target.value = '';
    if (!saved) { setResult(null); return; }
    const ctrl = new AbortController();
    pending.current = ctrl;
    setResult({busy: true});
    try {
      if (saved.size > 65536) throw Error('Choose a reconciliation worksheet smaller than 64 KB.');
      const query = new URLSearchParams({day, minutes: String(minutes), sha256: file.sha256});
      const response = await api.request(base + '/' + measure.key + '/time-target/record-movement/worksheet.csv?' + query, {rawResponse: true, signal: ctrl.signal});
      if (response.headers.get('content-type')?.split(';')[0] !== 'text/csv') throw Error('RoofUs could not load the current worksheet. Reopen the reconciliation.');
      const [reference, selected] = await Promise.all([response.arrayBuffer(), saved.arrayBuffer()]);
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', reference));
      if (Array.from(hash, v => v.toString(16).padStart(2,'0')).join('') !== file.sha256) throw Error('The current worksheet has changed. Reopen the reconciliation.');
      const decoder = new TextDecoder('utf-8', {fatal: true});
      const differences = compareWorksheets(decoder.decode(selected), decoder.decode(reference));
      if (!ctrl.signal.aborted) setResult({differences});
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setResult({error: err.status === 409 ? 'The current totals have changed. Reopen the reconciliation before comparing.' : err.message});
        if (err.status === 401 || err.status === 403) onFailure(err);
      }
    }
  }
  return <section aria-label="Saved worksheet comparison">
    <label>Check a saved worksheet <input type="file" accept=".csv,text/csv" onChange={check} style={{maxWidth:'100%'}}/></label>
    <p>The file stays on this device. RoofUs checks its figures against the current reconciliation.</p>
    {result?.busy && <p role="status">Checking worksheet…</p>}
    {result?.error && <p role="alert">{result.error}</p>}
    {result?.differences && (result.differences.length ? <>
      <p role="status">{result.differences.length} {result.differences.length === 1 ? 'figure differs' : 'figures differ'} from current totals.</p>
      <ul aria-label="Changed worksheet figures">{result.differences.map(d => <li key={d.group + d.figure}>
        <strong>{d.group} · {d.figure}</strong><br/>Saved {display(d.saved)} · Current {display(d.current)}
      </li>)}</ul>
      {file.canTrace && <WorksheetRecordTrace {...props} differences={result.differences}/>}
    </> : <p role="status">All six rows match the current worksheet.</p>)}
  </section>;
}
