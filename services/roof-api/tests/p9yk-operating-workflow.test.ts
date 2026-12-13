import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YK Period record review \u00b7 Inspections with unfinished findings", async () => {
  await checkPeriodRecords("inspection-in-progress-open", "in_progress", null);
});
