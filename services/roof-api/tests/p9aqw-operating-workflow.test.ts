import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQW Weekly record search \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkWeeklyRecordSearch("package-in-review-open", "in_review", null);
});
