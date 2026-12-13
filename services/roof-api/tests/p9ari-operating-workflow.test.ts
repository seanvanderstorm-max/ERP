import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARI Record week comparison \u00b7 Time from first field findings to completion", async () => {
  await checkRecordWeeks("inspection-in-progress-to-completed", "in_progress", "completed");
});
