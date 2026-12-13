import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANP Weekly record search \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkWeeklyRecordSearch("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
