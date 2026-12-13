import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XU Target history \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkTargetHistory("package-draft-open", "draft", null);
});
