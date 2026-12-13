import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YD Period record review \u00b7 Proposals returned for rewriting", async () => {
  await checkPeriodRecords("proposal-in-review-to-draft", "in_review", "draft");
});
