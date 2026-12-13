import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARK Record week comparison \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkRecordWeeks("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
