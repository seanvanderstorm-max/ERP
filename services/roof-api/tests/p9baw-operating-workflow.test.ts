import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAW Weekly total reconciliation \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkMovementTotals("progress-in-review-to-draft", "in_review", "draft");
});
