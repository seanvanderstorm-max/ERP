import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YL Period record review \u00b7 Time to authorize a prepared delivery", async () => {
  await checkPeriodRecords("delivery-prepared-to-authorized", "prepared", "authorized");
});
