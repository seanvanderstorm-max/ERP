import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVN Weekly record movement \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkRecordMovement("delivery-viewed-open", "viewed", null);
});
