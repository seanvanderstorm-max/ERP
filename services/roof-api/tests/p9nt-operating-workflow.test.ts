import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NT Weekly comparison \u00b7 Purchase orders waiting for review", async () => {
  await checkOperatingWeeks("order-in-review-open", "in_review", null);
});
