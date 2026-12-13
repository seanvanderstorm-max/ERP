import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMD Weekly record summary \u00b7 Job-cost sources returned for correction", async () => {
  await checkWeeklyRecordSummary("source-in-review-to-draft", "in_review", "draft");
});
