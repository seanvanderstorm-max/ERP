import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEY Weekly observations \u00b7 Time to submit a variance explanation", async () => {
  await checkWeekStays("variance-draft-to-in-review", "draft", "in_review");
});
