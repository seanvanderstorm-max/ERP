import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARH Record week comparison \u00b7 Time from scheduling to first inspection work", async () => {
  await checkRecordWeeks("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
