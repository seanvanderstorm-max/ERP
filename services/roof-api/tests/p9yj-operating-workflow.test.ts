import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YJ Period record review \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkPeriodRecords("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
