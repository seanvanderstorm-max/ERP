import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAP Weekly total reconciliation \u00b7 Time to submit daily field records", async () => {
  await checkMovementTotals("field-draft-to-in-review", "draft", "in_review");
});
