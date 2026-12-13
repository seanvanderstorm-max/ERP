import React from 'react';
import {GroupEditionField} from './GroupEditionField.jsx';
import {currentManagementAllocation} from './CurrentManagementAllocation.mjs';
import {showCents} from './lib/inventory-money.mjs';

export default function ManagementWithdrawal({detail, account, field, value, onChange}) {
  const active = currentManagementAllocation(detail.history, account);
  const allocation = active?.result.accountAllocation;
  const predecessor = allocation?.predecessor;
  const earlier = predecessor && detail.history.find(event => event.sha256 === predecessor.sha256);
  return <div>
    <GroupEditionField {...{field, value, onChange}} detail={{...detail, history:active ? [active] : []}}/>
    {active && <p>{earlier
      ? <>Withdrawing edition {active.revision} restores edition {earlier.revision}. The account will have <strong>{showCents(earlier.result.accountAllocation.allocatedCents)}</strong> assigned and <strong>{showCents(earlier.result.accountAllocation.unassignedCents)}</strong> unassigned.</>
      : <>Withdrawing this first allocation leaves the full sealed balance of <strong>{showCents(allocation.companyCents)}</strong> unassigned.</>}</p>}
    {account && !active && <p>This account has no current allocation to withdraw.</p>}
  </div>;
}
