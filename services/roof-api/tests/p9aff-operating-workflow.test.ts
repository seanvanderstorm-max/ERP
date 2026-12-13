import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFF Weekly observations \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkWeekStays("match-in-review-to-draft", "in_review", "draft");
});
