import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWU Weekly record movement \u00b7 Time to submit daily field records", async () => {
  await checkRecordMovement("field-draft-to-in-review", "draft", "in_review");
});
