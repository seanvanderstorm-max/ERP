import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJW Weekly record summary \u00b7 Time to authorize a prepared delivery", async () => {
  await checkWeeklyRecordSummary("delivery-prepared-to-authorized", "prepared", "authorized");
});
