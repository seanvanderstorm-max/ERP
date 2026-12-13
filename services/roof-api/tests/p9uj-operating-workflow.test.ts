import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UJ Target history \u00b7 Prepared proposals reopened for revision", async () => {
  await checkTargetHistory("proposal-prepared-to-draft", "prepared", "draft");
});
