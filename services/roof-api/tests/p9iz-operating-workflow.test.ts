import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IZ Proposals awaiting a reviewer", async () => {
  await checkBaseline("proposal-in-review-open", {"from": "in_review", "to": null, "title": "Proposals awaiting a reviewer"});
});
