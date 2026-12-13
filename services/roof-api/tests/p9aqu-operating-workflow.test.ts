import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQU Weekly record search \u00b7 Accounting handoffs returned for correction", async () => {
  await checkWeeklyRecordSearch("package-in-review-to-draft", "in_review", "draft");
});
