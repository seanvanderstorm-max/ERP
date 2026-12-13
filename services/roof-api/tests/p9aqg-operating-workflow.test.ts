import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQG Weekly record search \u00b7 Time to approve a cost change", async () => {
  await checkWeeklyRecordSearch("change-in-review-to-accepted", "in_review", "accepted");
});
