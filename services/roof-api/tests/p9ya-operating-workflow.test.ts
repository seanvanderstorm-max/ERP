import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YA Period record review \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkPeriodRecords("estimate-draft-open", "draft", null);
});
