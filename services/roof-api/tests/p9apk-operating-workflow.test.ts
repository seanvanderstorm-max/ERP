import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APK Weekly record search \u00b7 Time to verify installed progress", async () => {
  await checkWeeklyRecordSearch("progress-in-review-to-accepted", "in_review", "accepted");
});
