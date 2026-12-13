import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYK Weekly record movement \u00b7 Accounting handoffs returned for correction", async () => {
  await checkRecordMovement("package-in-review-to-draft", "in_review", "draft");
});
