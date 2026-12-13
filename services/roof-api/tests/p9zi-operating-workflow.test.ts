import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZI Period record review \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkPeriodRecords("issue-uncertain-open", "uncertain", null);
});
