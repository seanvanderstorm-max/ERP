import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMQ Weekly record summary \u00b7 Variance explanations returned to the preparer", async () => {
  await checkWeeklyRecordSummary("variance-in-review-to-draft", "in_review", "draft");
});
