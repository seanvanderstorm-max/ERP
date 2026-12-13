import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANF Weekly record search \u00b7 Estimates waiting for pricing approval", async () => {
  await checkWeeklyRecordSearch("estimate-in-review-open", "in_review", null);
});
