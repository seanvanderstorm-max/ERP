import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOZ Weekly record search \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkWeeklyRecordSearch("case-in-review-open", "in_review", null);
});
