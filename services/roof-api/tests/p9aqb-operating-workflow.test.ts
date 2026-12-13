import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQB Weekly record search \u00b7 Time to submit a job-cost allocation", async () => {
  await checkWeeklyRecordSearch("allocation-draft-to-in-review", "draft", "in_review");
});
