import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABD Period record review \u00b7 Time to submit a variance explanation", async () => {
  await checkPeriodRecords("variance-draft-to-in-review", "draft", "in_review");
});
