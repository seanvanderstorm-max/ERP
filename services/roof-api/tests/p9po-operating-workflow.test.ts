import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PO Weekly comparison \u00b7 Time to submit a cost change", async () => {
  await checkOperatingWeeks("change-draft-to-in-review", "draft", "in_review");
});
