import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YS Period record review \u00b7 Time to accept a recorded contract", async () => {
  await checkPeriodRecords("contract-recorded-to-accepted", "recorded", "accepted");
});
