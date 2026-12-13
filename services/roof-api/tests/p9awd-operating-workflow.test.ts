import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWD Weekly record movement \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkRecordMovement("issue-processing-to-acknowledged", "processing", "acknowledged");
});
