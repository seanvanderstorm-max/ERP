import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYB Weekly record movement \u00b7 Variance explanations returned to the preparer", async () => {
  await checkRecordMovement("variance-in-review-to-draft", "in_review", "draft");
});
