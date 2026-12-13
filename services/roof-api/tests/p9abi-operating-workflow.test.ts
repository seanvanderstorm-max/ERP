import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABI Period record review \u00b7 Time to submit an invoice match", async () => {
  await checkPeriodRecords("match-draft-to-in-review", "draft", "in_review");
});
