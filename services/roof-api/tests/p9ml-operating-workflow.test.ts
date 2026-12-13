import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9ML Weekly comparison \u00b7 Time to submit an estimate", async () => {
  await checkOperatingWeeks("estimate-draft-to-in-review", "draft", "in_review");
});
