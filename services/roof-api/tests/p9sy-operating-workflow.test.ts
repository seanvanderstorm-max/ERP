import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SY Time target review \u00b7 Unsubmitted closeout packets", async () => {
  await checkTimeTarget("closeout-draft-open", "draft", null);
});
