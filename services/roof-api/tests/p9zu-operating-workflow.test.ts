import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZU Period record review \u00b7 Time to submit a crew plan", async () => {
  await checkPeriodRecords("plan-draft-to-in-review", "draft", "in_review");
});
