import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PQ Weekly comparison \u00b7 Cost changes returned for clarification", async () => {
  await checkOperatingWeeks("change-in-review-to-draft", "in_review", "draft");
});
