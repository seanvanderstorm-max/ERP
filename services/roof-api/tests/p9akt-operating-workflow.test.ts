import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKT Weekly record summary \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkWeeklyRecordSummary("issue-uncertain-open", "uncertain", null);
});
