import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANE Weekly record search \u00b7 Estimate reviews returned for changes", async () => {
  await checkWeeklyRecordSearch("estimate-in-review-to-draft", "in_review", "draft");
});
