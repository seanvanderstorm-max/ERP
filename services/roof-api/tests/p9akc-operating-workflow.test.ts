import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKC Weekly record summary \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkWeeklyRecordSummary("delivery-viewed-open", "viewed", null);
});
