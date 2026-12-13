import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APW Weekly record search \u00b7 Time to submit a job-cost source", async () => {
  await checkWeeklyRecordSearch("source-draft-to-in-review", "draft", "in_review");
});
