import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANN Weekly record search \u00b7 Time from first field findings to completion", async () => {
  await checkWeeklyRecordSearch("inspection-in-progress-to-completed", "in_progress", "completed");
});
