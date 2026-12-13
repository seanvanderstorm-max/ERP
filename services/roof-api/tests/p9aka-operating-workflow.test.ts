import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKA Weekly record summary \u00b7 Viewed proposals declined", async () => {
  await checkWeeklyRecordSummary("delivery-viewed-to-declined", "viewed", "declined");
});
