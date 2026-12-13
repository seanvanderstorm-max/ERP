import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YR Period record review \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkPeriodRecords("delivery-viewed-open", "viewed", null);
});
