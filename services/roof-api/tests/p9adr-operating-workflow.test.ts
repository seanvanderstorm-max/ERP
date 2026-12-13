import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADR Weekly observations \u00b7 Crew plans returned for revision", async () => {
  await checkWeekStays("plan-in-review-to-draft", "in_review", "draft");
});
