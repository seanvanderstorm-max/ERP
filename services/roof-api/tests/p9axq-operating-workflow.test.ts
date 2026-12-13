import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXQ Weekly record movement \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkRecordMovement("source-draft-open", "draft", null);
});
