import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NS Weekly comparison \u00b7 Purchase orders returned for correction", async () => {
  await checkOperatingWeeks("order-in-review-to-draft", "in_review", "draft");
});
