import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQH Weekly record search \u00b7 Cost changes returned for clarification", async () => {
  await checkWeeklyRecordSearch("change-in-review-to-draft", "in_review", "draft");
});
