import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWQ Weekly record movement \u00b7 Time to submit a crew plan", async () => {
  await checkRecordMovement("plan-draft-to-in-review", "draft", "in_review");
});
