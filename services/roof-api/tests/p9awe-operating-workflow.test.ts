import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWE Weekly record movement \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkRecordMovement("issue-uncertain-open", "uncertain", null);
});
