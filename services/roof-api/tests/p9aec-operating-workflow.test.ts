import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEC Weekly observations \u00b7 Time to submit punch item evidence", async () => {
  await checkWeekStays("punch-draft-to-in-review", "draft", "in_review");
});
