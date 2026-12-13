import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYG Weekly record movement \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkRecordMovement("match-in-review-to-draft", "in_review", "draft");
});
