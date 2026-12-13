import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OL Weekly comparison \u00b7 Crew plans returned for revision", async () => {
  await checkOperatingWeeks("plan-in-review-to-draft", "in_review", "draft");
});
