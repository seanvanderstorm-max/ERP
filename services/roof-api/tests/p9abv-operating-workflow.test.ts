import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABV Weekly observations \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkWeekStays("estimate-draft-open", "draft", null);
});
