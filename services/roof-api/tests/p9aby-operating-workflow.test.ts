import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABY Weekly observations \u00b7 Proposals returned for rewriting", async () => {
  await checkWeekStays("proposal-in-review-to-draft", "in_review", "draft");
});
