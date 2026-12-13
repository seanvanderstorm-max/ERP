import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFA Weekly observations \u00b7 Variance explanations returned to the preparer", async () => {
  await checkWeekStays("variance-in-review-to-draft", "in_review", "draft");
});
