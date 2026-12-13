import React from 'react';
import ReportWorkbookPicker from './ReportWorkbookPicker.jsx';

export default function BudgetCatalog({api, onFailure, selected, current, open, locked}) {
  return <ReportWorkbookPicker api={api} path="/v1/operating-budgets" label="Budget workbooks"
    noun="budget" plural="budgets" current={selected ? {id:selected, title:current?.title} : null}
    onChange={open} onFailure={onFailure} disabled={locked}/>;
}
