import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZA Period record review \u00b7 Unrecovered takeoff failures", async () => {
  await checkPeriodRecords("takeoff-failed-open", "failed", null);
});
