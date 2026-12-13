import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUT Weekly record movement \u00b7 Time to approve a submitted estimate", async () => {
  await checkRecordMovement("estimate-in-review-to-approved", "in_review", "approved");
});
