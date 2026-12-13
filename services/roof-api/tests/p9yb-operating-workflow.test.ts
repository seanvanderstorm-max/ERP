import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YB Period record review \u00b7 Time to prepare a proposal for review", async () => {
  await checkPeriodRecords("proposal-draft-to-in-review", "draft", "in_review");
});
