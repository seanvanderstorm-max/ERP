import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XM Target history \u00b7 Variance explanations still in preparation", async () => {
  await checkTargetHistory("variance-draft-open", "draft", null);
});
