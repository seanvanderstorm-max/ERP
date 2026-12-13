import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWI Weekly record movement \u00b7 Material receipts returned for correction", async () => {
  await checkRecordMovement("receipt-in-review-to-draft", "in_review", "draft");
});
