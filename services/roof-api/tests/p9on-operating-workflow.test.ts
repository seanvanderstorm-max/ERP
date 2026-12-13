import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9ON Weekly comparison \u00b7 Time to submit daily field records", async () => {
  await checkOperatingWeeks("field-draft-to-in-review", "draft", "in_review");
});
