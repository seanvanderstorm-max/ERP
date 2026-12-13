import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APS Weekly record search \u00b7 Time to accept a job closeout packet", async () => {
  await checkWeeklyRecordSearch("closeout-in-review-to-accepted", "in_review", "accepted");
});
