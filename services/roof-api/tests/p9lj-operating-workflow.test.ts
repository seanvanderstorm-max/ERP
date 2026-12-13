import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LJ Closeouts awaiting independent review", async () => {
  await checkBaseline("closeout-in-review-open", {"from": "in_review", "to": null, "title": "Closeouts awaiting independent review"});
});
