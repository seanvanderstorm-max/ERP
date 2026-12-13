import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXK Weekly record movement \u00b7 Unsubmitted closeout packets", async () => {
  await checkRecordMovement("closeout-draft-open", "draft", null);
});
