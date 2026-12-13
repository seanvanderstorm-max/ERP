import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOW Weekly record search \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkWeeklyRecordSearch("case-in-review-to-accepted", "in_review", "accepted");
});
