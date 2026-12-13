import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANO Weekly record search \u00b7 Completed inspections reopened", async () => {
  await checkWeeklyRecordSearch("inspection-completed-to-in-progress", "completed", "in_progress");
});
