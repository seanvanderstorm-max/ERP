import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKM Weekly record summary \u00b7 Time to submit a purchase order", async () => {
  await checkWeeklyRecordSummary("order-draft-to-in-review", "draft", "in_review");
});
