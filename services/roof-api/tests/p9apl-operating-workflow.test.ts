import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APL Weekly record search \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkWeeklyRecordSearch("progress-in-review-to-draft", "in_review", "draft");
});
