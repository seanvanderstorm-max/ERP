import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAZ Period record review \u00b7 Time to submit a cost change", async () => {
  await checkPeriodRecords("change-draft-to-in-review", "draft", "in_review");
});
