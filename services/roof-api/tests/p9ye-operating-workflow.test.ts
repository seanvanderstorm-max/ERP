import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YE Period record review \u00b7 Prepared proposals reopened for revision", async () => {
  await checkPeriodRecords("proposal-prepared-to-draft", "prepared", "draft");
});
