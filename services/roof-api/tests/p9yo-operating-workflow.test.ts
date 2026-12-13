import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YO Period record review \u00b7 Time from proposal view to signature", async () => {
  await checkPeriodRecords("delivery-viewed-to-executed", "viewed", "executed");
});
