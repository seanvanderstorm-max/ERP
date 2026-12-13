import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANQ Weekly record search \u00b7 Inspections with unfinished findings", async () => {
  await checkWeeklyRecordSearch("inspection-in-progress-open", "in_progress", null);
});
