import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APC Weekly record search \u00b7 Crew plans returned for revision", async () => {
  await checkWeeklyRecordSearch("plan-in-review-to-draft", "in_review", "draft");
});
