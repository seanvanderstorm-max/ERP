import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYA Weekly record movement \u00b7 Time to clear a variance explanation", async () => {
  await checkRecordMovement("variance-in-review-to-accepted", "in_review", "accepted");
});
