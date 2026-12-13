import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALK Weekly record summary \u00b7 Time to accept crew production records", async () => {
  await checkWeeklyRecordSummary("field-in-review-to-accepted", "in_review", "accepted");
});
