import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADY Weekly observations \u00b7 Time to submit an installed progress review", async () => {
  await checkWeekStays("progress-draft-to-in-review", "draft", "in_review");
});
