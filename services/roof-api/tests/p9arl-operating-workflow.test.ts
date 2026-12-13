import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARL Record week comparison \u00b7 Inspections with unfinished findings", async () => {
  await checkRecordWeeks("inspection-in-progress-open", "in_progress", null);
});
