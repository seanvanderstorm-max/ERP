import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEJ Weekly observations \u00b7 Unsubmitted closeout packets", async () => {
  await checkWeekStays("closeout-draft-open", "draft", null);
});
