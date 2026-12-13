import React, {useState} from 'react';
import {PageControls, useInventoryPage} from './InventoryChoices.jsx';

function Results({api, path, query, label, noun, plural, current, onChange, disabled, onFailure}) {
  const endpoint = path + (query ? '?' + new URLSearchParams({search:query}) : '');
  const page = useInventoryPage(api, endpoint, result => result.items, onFailure);
  const choices = plural ?? noun + ' workbooks';
  return <>
    <label>{label}<select aria-label={label} value={current?.id ?? ''} disabled={disabled} onChange={e => onChange(e.target.value)}>
      <option value="">Choose a {noun}</option>
      {current?.id && !page.items.some(item => item.id === current.id) &&
        <option value={current.id}>{current.title ?? 'Selected ' + noun}</option>}
      {page.items.map(item => <option key={item.id} value={item.id}>{item.title} · {item.periodStart} to {item.periodEnd}</option>)}
    </select></label>
    {page.busy && <small role="status">Loading {noun} choices…</small>}
    {!page.busy && !page.error && !page.items.length &&
      <p role="status">No {choices} {query ? 'match this name.' : 'are available.'}</p>}
    <PageControls page={page} label={'Load more ' + choices}/>
  </>;
}

export default function ReportWorkbookPicker(props) {
  const [draft, setDraft] = useState(''), [query, find] = useState('');
  const choices = props.plural ?? props.noun + ' workbooks';
  function search() { find(draft.trim()); }
  return <div className="group-picker">
    <label>Find a {props.noun}<input type="search" maxLength={160} disabled={props.disabled} value={draft}
      onChange={e => setDraft(e.target.value)} onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); search(); }
      }}/></label>
    <button type="button" className="text-button" disabled={props.disabled} onClick={search}>Search all {choices}</button>
    {query && <button type="button" className="text-button" disabled={props.disabled} onClick={() => { setDraft(''); find(''); }}>
      {props.plural ? 'Clear ' + props.noun + ' search' : 'Clear search'}
    </button>}
    <Results key={query} query={query} {...props}/>
  </div>;
}
