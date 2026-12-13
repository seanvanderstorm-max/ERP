import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASH Record week comparison \u00b7 Time to record successful supplier dispatch", async () => {
  await checkRecordWeeks("issue-processing-to-sent", "processing", "sent");
});
