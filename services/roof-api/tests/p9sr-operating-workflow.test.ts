import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SR Time target review \u00b7 Time to submit punch item evidence", async () => {
  await checkTimeTarget("punch-draft-to-in-review", "draft", "in_review");
});
