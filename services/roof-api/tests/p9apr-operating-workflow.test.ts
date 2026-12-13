import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APR Weekly record search \u00b7 Time to assemble a job closeout", async () => {
  await checkWeeklyRecordSearch("closeout-draft-to-in-review", "draft", "in_review");
});
