import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWZ Weekly record movement \u00b7 Time to submit an installed progress review", async () => {
  await checkRecordMovement("progress-draft-to-in-review", "draft", "in_review");
});
