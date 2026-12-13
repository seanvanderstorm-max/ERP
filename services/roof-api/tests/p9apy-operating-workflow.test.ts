import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APY Weekly record search \u00b7 Job-cost sources returned for correction", async () => {
  await checkWeeklyRecordSearch("source-in-review-to-draft", "in_review", "draft");
});
