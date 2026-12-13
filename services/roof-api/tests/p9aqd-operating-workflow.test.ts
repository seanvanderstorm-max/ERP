import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQD Weekly record search \u00b7 Cost allocations returned for recoding", async () => {
  await checkWeeklyRecordSearch("allocation-in-review-to-draft", "in_review", "draft");
});
