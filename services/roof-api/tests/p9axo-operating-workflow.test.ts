import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXO Weekly record movement \u00b7 Job-cost sources returned for correction", async () => {
  await checkRecordMovement("source-in-review-to-draft", "in_review", "draft");
});
