import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCG Weekly total reconciliation \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkMovementTotals("package-draft-open", "draft", null);
});
