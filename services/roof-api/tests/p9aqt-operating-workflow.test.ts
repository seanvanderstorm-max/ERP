import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQT Weekly record search \u00b7 Time to accept an accounting handoff", async () => {
  await checkWeeklyRecordSearch("package-in-review-to-accepted", "in_review", "accepted");
});
