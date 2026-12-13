import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOH Weekly record search \u00b7 Time to submit a purchase order", async () => {
  await checkWeeklyRecordSearch("order-draft-to-in-review", "draft", "in_review");
});
