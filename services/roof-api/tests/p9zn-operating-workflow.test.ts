import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZN Period record review \u00b7 Unsubmitted material receipts", async () => {
  await checkPeriodRecords("receipt-draft-open", "draft", null);
});
