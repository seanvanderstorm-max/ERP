import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOR Weekly record search \u00b7 Time to verify received materials", async () => {
  await checkWeeklyRecordSearch("receipt-in-review-to-accepted", "in_review", "accepted");
});
