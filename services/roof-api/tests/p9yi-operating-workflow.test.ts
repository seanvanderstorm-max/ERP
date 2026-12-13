import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YI Period record review \u00b7 Completed inspections reopened", async () => {
  await checkPeriodRecords("inspection-completed-to-in-progress", "completed", "in_progress");
});
