import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APX Weekly record search \u00b7 Time to verify a job-cost source", async () => {
  await checkWeeklyRecordSearch("source-in-review-to-accepted", "in_review", "accepted");
});
