import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALQ Weekly record summary \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkWeeklyRecordSummary("progress-in-review-to-draft", "in_review", "draft");
});
