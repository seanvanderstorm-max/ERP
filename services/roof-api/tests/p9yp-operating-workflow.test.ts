import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YP Period record review \u00b7 Viewed proposals declined", async () => {
  await checkPeriodRecords("delivery-viewed-to-declined", "viewed", "declined");
});
