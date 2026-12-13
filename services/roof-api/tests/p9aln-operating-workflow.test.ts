import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALN Weekly record summary \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkWeeklyRecordSummary("field-in-review-open", "in_review", null);
});
