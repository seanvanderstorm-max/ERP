import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOJ Weekly record search \u00b7 Purchase orders returned for correction", async () => {
  await checkWeeklyRecordSearch("order-in-review-to-draft", "in_review", "draft");
});
