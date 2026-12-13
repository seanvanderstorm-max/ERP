import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WE Target history \u00b7 Time to accept crew production records", async () => {
  await checkTargetHistory("field-in-review-to-accepted", "in_review", "accepted");
});
