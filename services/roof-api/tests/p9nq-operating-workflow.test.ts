import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NQ Weekly comparison \u00b7 Time to submit a purchase order", async () => {
  await checkOperatingWeeks("order-draft-to-in-review", "draft", "in_review");
});
