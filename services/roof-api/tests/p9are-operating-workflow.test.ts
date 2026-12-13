import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARE Record week comparison \u00b7 Proposals returned for rewriting", async () => {
  await checkRecordWeeks("proposal-in-review-to-draft", "in_review", "draft");
});
