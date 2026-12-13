import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWF Weekly record movement \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkRecordMovement("issue-sent-open", "sent", null);
});
