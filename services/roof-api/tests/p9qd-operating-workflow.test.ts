import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9QD Weekly comparison \u00b7 Accounting handoffs returned for correction", async () => {
  await checkOperatingWeeks("package-in-review-to-draft", "in_review", "draft");
});
