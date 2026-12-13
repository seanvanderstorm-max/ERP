import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMZ Weekly record summary \u00b7 Accounting handoffs returned for correction", async () => {
  await checkWeeklyRecordSummary("package-in-review-to-draft", "in_review", "draft");
});
