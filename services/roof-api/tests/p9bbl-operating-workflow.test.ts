import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBL Weekly total reconciliation \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkMovementTotals("source-draft-open", "draft", null);
});
