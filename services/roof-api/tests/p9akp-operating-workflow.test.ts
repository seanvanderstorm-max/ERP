import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKP Weekly record summary \u00b7 Purchase orders waiting for review", async () => {
  await checkWeeklyRecordSummary("order-in-review-open", "in_review", null);
});
