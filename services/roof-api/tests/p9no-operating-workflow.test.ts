import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NO Weekly comparison \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkOperatingWeeks("takeoff-review-ready-open", "review_ready", null);
});
