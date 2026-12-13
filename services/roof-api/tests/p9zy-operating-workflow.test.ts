import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZY Period record review \u00b7 Time to submit daily field records", async () => {
  await checkPeriodRecords("field-draft-to-in-review", "draft", "in_review");
});
