import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFJ Weekly observations \u00b7 Accounting handoffs returned for correction", async () => {
  await checkWeekStays("package-in-review-to-draft", "in_review", "draft");
});
