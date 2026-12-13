import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9XW Period record review \u00b7 Time to submit an estimate", async () => {
  await checkPeriodRecords("estimate-draft-to-in-review", "draft", "in_review");
});
