import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOV Weekly record search \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkWeeklyRecordSearch("case-draft-to-in-review", "draft", "in_review");
});
