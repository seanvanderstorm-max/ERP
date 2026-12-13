import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEU Weekly observations \u00b7 Time to submit a cost change", async () => {
  await checkWeekStays("change-draft-to-in-review", "draft", "in_review");
});
