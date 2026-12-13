import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWY Weekly record movement \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkRecordMovement("field-in-review-open", "in_review", null);
});
