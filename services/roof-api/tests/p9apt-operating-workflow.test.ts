import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APT Weekly record search \u00b7 Closeout packets returned for missing support", async () => {
  await checkWeeklyRecordSearch("closeout-in-review-to-draft", "in_review", "draft");
});
