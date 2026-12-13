import React from 'react';
import ReportWorkbookPicker from './ReportWorkbookPicker.jsx';

export default function ComparisonCatalog({api, onFailure, selected, current, open, locked}) {
  return <ReportWorkbookPicker api={api} path="/v1/comparative-statements" label="Comparison workbooks"
    noun="comparison" plural="comparisons" current={selected ? {id:selected, title:current?.title} : null}
    onChange={open} onFailure={onFailure} disabled={locked}/>;
}
