import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YG Period record review \u00b7 Time from scheduling to first inspection work", async () => {
  await checkPeriodRecords("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
