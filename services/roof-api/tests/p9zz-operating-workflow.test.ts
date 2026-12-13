import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZZ Period record review \u00b7 Time to accept crew production records", async () => {
  await checkPeriodRecords("field-in-review-to-accepted", "in_review", "accepted");
});
