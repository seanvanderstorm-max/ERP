import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWW Weekly record movement \u00b7 Daily reports returned to the field", async () => {
  await checkRecordMovement("field-in-review-to-draft", "in_review", "draft");
});
