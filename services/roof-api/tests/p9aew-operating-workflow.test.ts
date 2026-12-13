import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEW Weekly observations \u00b7 Cost changes returned for clarification", async () => {
  await checkWeekStays("change-in-review-to-draft", "in_review", "draft");
});
