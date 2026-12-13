import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADW Weekly observations \u00b7 Daily field reports awaiting submission", async () => {
  await checkWeekStays("field-draft-open", "draft", null);
});
