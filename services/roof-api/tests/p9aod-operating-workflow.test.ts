import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOD Weekly record search \u00b7 Time to verify extracted quantities", async () => {
  await checkWeeklyRecordSearch("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
