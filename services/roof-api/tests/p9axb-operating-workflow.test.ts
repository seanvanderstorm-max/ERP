import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXB Weekly record movement \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkRecordMovement("progress-in-review-to-draft", "in_review", "draft");
});
