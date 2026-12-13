import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OW Weekly comparison \u00b7 Time to submit punch item evidence", async () => {
  await checkOperatingWeeks("punch-draft-to-in-review", "draft", "in_review");
});
