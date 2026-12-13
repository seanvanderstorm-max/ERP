import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYF Weekly record movement \u00b7 Time to approve a supplier invoice match", async () => {
  await checkRecordMovement("match-in-review-to-accepted", "in_review", "accepted");
});
