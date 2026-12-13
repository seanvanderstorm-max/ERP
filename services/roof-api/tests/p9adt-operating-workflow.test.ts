import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADT Weekly observations \u00b7 Time to submit daily field records", async () => {
  await checkWeekStays("field-draft-to-in-review", "draft", "in_review");
});
