import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQK Weekly record search \u00b7 Time to clear a variance explanation", async () => {
  await checkWeeklyRecordSearch("variance-in-review-to-accepted", "in_review", "accepted");
});
