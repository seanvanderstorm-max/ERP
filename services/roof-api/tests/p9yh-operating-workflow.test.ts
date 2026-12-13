import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YH Period record review \u00b7 Time from first field findings to completion", async () => {
  await checkPeriodRecords("inspection-in-progress-to-completed", "in_progress", "completed");
});
