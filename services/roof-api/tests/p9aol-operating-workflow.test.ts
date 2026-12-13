import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOL Weekly record search \u00b7 Time to queue an authorized supplier order", async () => {
  await checkWeeklyRecordSearch("issue-authorized-to-queued", "authorized", "queued");
});
