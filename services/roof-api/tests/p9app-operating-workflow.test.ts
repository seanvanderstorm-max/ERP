import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APP Weekly record search \u00b7 Punch evidence returned for correction", async () => {
  await checkWeeklyRecordSearch("punch-in-review-to-draft", "in_review", "draft");
});
