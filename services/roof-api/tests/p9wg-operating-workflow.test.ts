import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WG Target history \u00b7 Daily field reports awaiting submission", async () => {
  await checkTargetHistory("field-draft-open", "draft", null);
});
