import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALL Weekly record summary \u00b7 Daily reports returned to the field", async () => {
  await checkWeeklyRecordSummary("field-in-review-to-draft", "in_review", "draft");
});
