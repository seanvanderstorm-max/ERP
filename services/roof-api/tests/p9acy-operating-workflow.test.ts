import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACY Weekly observations \u00b7 Purchase orders returned for correction", async () => {
  await checkWeekStays("order-in-review-to-draft", "in_review", "draft");
});
