import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OO Weekly comparison \u00b7 Time to accept crew production records", async () => {
  await checkOperatingWeeks("field-in-review-to-accepted", "in_review", "accepted");
});
