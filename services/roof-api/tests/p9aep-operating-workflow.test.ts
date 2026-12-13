import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEP Weekly observations \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeekStays("source-draft-open", "draft", null);
});
