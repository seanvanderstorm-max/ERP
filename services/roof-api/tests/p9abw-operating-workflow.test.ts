import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABW Weekly observations \u00b7 Time to prepare a proposal for review", async () => {
  await checkWeekStays("proposal-draft-to-in-review", "draft", "in_review");
});
