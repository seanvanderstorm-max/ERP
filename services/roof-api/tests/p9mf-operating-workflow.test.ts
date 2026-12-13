import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MF Invoice matches awaiting review", async () => {
  await checkBaseline("match-in-review-open", {"from": "in_review", "to": null, "title": "Invoice matches awaiting review"});
});
