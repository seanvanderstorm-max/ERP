import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ANB Weekly record summary \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkWeeklyRecordSummary("package-in-review-open", "in_review", null);
});
