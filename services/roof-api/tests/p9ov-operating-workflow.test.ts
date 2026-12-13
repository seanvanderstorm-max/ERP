import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OV Weekly comparison \u00b7 Installed progress awaiting verification", async () => {
  await checkOperatingWeeks("progress-in-review-open", "in_review", null);
});
