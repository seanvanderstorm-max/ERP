import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXF Weekly record movement \u00b7 Punch evidence returned for correction", async () => {
  await checkRecordMovement("punch-in-review-to-draft", "in_review", "draft");
});
