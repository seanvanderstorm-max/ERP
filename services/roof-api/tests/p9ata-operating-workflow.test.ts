import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATA Record week comparison \u00b7 Time to accept crew production records", async () => {
  await checkRecordWeeks("field-in-review-to-accepted", "in_review", "accepted");
});
