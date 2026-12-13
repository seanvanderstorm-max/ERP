import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANM Weekly record search \u00b7 Time from scheduling to first inspection work", async () => {
  await checkWeeklyRecordSearch("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
