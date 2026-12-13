import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKB Weekly record summary \u00b7 Sent proposals awaiting a first response", async () => {
  await checkWeeklyRecordSummary("delivery-sent-open", "sent", null);
});
