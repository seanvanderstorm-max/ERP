import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABP Period record review \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkPeriodRecords("package-draft-open", "draft", null);
});
