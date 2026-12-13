import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQQ Weekly record search \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkWeeklyRecordSearch("match-in-review-to-draft", "in_review", "draft");
});
