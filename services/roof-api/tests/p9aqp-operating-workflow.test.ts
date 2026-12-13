import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQP Weekly record search \u00b7 Time to approve a supplier invoice match", async () => {
  await checkWeeklyRecordSearch("match-in-review-to-accepted", "in_review", "accepted");
});
