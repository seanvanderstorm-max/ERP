import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IT Estimates waiting for pricing approval", async () => {
  await checkBaseline("estimate-in-review-open", {"from": "in_review", "to": null, "title": "Estimates waiting for pricing approval"});
});
