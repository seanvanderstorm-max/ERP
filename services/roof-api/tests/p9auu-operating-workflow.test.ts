import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUU Weekly record movement \u00b7 Estimate reviews returned for changes", async () => {
  await checkRecordMovement("estimate-in-review-to-draft", "in_review", "draft");
});
