import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MQ Weekly comparison \u00b7 Time to prepare a proposal for review", async () => {
  await checkOperatingWeeks("proposal-draft-to-in-review", "draft", "in_review");
});
