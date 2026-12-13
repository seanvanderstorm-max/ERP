import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADK Weekly observations \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkWeekStays("case-draft-to-in-review", "draft", "in_review");
});
