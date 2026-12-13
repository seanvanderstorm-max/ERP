import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WH Target history \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkTargetHistory("field-in-review-open", "in_review", null);
});
