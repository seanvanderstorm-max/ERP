import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YY Period record review \u00b7 Takeoff processing failures after intake", async () => {
  await checkPeriodRecords("takeoff-intake-to-failed", "intake", "failed");
});
