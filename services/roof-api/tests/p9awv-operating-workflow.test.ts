import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWV Weekly record movement \u00b7 Time to accept crew production records", async () => {
  await checkRecordMovement("field-in-review-to-accepted", "in_review", "accepted");
});
