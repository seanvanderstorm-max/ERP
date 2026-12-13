import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANJ Weekly record search \u00b7 Proposals returned for rewriting", async () => {
  await checkWeeklyRecordSearch("proposal-in-review-to-draft", "in_review", "draft");
});
