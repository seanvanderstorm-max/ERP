import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APV Weekly record search \u00b7 Closeouts awaiting independent review", async () => {
  await checkWeeklyRecordSearch("closeout-in-review-open", "in_review", null);
});
