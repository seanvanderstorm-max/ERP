import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVL Weekly record movement \u00b7 Viewed proposals declined", async () => {
  await checkRecordMovement("delivery-viewed-to-declined", "viewed", "declined");
});
