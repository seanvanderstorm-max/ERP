import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MS Weekly comparison \u00b7 Proposals returned for rewriting", async () => {
  await checkOperatingWeeks("proposal-in-review-to-draft", "in_review", "draft");
});
