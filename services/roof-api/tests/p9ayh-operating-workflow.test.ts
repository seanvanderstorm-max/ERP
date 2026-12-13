import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYH Weekly record movement \u00b7 Invoice matches awaiting review", async () => {
  await checkRecordMovement("match-in-review-open", "in_review", null);
});
