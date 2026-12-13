import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARJ Record week comparison \u00b7 Completed inspections reopened", async () => {
  await checkRecordWeeks("inspection-completed-to-in-progress", "completed", "in_progress");
});
