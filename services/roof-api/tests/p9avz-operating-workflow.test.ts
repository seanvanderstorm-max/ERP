import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVZ Weekly record movement \u00b7 Purchase orders returned for correction", async () => {
  await checkRecordMovement("order-in-review-to-draft", "in_review", "draft");
});
