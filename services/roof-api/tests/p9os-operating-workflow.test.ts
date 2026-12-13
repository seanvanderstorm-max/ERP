import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OS Weekly comparison \u00b7 Time to submit an installed progress review", async () => {
  await checkOperatingWeeks("progress-draft-to-in-review", "draft", "in_review");
});
