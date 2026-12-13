import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASG Record week comparison \u00b7 Time to queue an authorized supplier order", async () => {
  await checkRecordWeeks("issue-authorized-to-queued", "authorized", "queued");
});
