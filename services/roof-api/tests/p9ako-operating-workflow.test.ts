import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKO Weekly record summary \u00b7 Purchase orders returned for correction", async () => {
  await checkWeeklyRecordSummary("order-in-review-to-draft", "in_review", "draft");
});
