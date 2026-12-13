import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABB Period record review \u00b7 Cost changes returned for clarification", async () => {
  await checkPeriodRecords("change-in-review-to-draft", "in_review", "draft");
});
