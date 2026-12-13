import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEA Weekly observations \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkWeekStays("progress-in-review-to-draft", "in_review", "draft");
});
