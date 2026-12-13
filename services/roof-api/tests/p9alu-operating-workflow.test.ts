import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALU Weekly record summary \u00b7 Punch evidence returned for correction", async () => {
  await checkWeeklyRecordSummary("punch-in-review-to-draft", "in_review", "draft");
});
