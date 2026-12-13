import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJX Weekly record summary \u00b7 Time from authorization to sending", async () => {
  await checkWeeklyRecordSummary("delivery-authorized-to-sent", "authorized", "sent");
});
