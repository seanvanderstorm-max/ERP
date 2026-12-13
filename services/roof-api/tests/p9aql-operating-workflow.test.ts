import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQL Weekly record search \u00b7 Variance explanations returned to the preparer", async () => {
  await checkWeeklyRecordSearch("variance-in-review-to-draft", "in_review", "draft");
});
