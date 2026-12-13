import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASK Record week comparison \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkRecordWeeks("issue-sent-open", "sent", null);
});
