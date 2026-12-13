import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NG Weekly comparison \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkOperatingWeeks("delivery-viewed-open", "viewed", null);
});
