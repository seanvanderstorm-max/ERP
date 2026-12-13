import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APZ Weekly record search \u00b7 Job-cost sources waiting for verification", async () => {
  await checkWeeklyRecordSearch("source-in-review-open", "in_review", null);
});
