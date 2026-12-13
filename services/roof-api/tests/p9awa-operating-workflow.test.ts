import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWA Weekly record movement \u00b7 Purchase orders waiting for review", async () => {
  await checkRecordMovement("order-in-review-open", "in_review", null);
});
