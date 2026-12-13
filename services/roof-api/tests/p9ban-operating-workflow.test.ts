import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAN Weekly total reconciliation \u00b7 Crew plans returned for revision", async () => {
  await checkMovementTotals("plan-in-review-to-draft", "in_review", "draft");
});
