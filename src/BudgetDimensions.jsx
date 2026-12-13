import React from 'react';
import {GroupTable} from './GroupTables.jsx';

export default function BudgetDimensions({book}){
  return <>{book.branches?.length>0&&<details><summary>Participating branches ({book.branches.length})</summary>
    <ul>{book.branches.map(b=><li key={b.id}>{b.label??b.name??b.id}</li>)}</ul></details>}
    {book.departments?.length>0&&<details><summary>Budget department directory ({book.departments.length})</summary>
      <GroupTable title="Budget department directory" rows={book.departments} columns={[['code','Code'],['label','Department']]}/></details>}
    {book.accounts?.length>0&&<details><summary>Planning chart of accounts ({book.accounts.length})</summary>
      <GroupTable title="Planning chart of accounts" rows={book.accounts} columns={[['code','Code'],['label','Account'],['classification','Classification']]}/></details>}
    {/* operating dimensions */}
  </>;
}
