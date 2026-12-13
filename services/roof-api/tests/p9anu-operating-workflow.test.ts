import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANU Weekly record search \u00b7 Time from proposal view to signature", async () => {
  await checkWeeklyRecordSearch("delivery-viewed-to-executed", "viewed", "executed");
});
