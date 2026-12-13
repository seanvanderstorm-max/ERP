import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVB Weekly record movement \u00b7 Proposals awaiting a reviewer", async () => {
  await checkRecordMovement("proposal-in-review-open", "in_review", null);
});
