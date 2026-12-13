import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCD Weekly total reconciliation \u00b7 Time to assemble an accounting handoff", async () => {
  await checkMovementTotals("package-draft-to-in-review", "draft", "in_review");
});
