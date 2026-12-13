import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APF Weekly record search \u00b7 Time to accept crew production records", async () => {
  await checkWeeklyRecordSearch("field-in-review-to-accepted", "in_review", "accepted");
});
