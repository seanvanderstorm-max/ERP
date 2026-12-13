import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBF Weekly total reconciliation \u00b7 Unsubmitted closeout packets", async () => {
  await checkMovementTotals("closeout-draft-open", "draft", null);
});
