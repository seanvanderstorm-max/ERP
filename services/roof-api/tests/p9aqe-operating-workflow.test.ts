import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQE Weekly record search \u00b7 Cost allocations awaiting approval", async () => {
  await checkWeeklyRecordSearch("allocation-in-review-open", "in_review", null);
});
