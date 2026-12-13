import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LS Cost allocations awaiting approval", async () => {
  await checkBaseline("allocation-in-review-open", {"from": "in_review", "to": null, "title": "Cost allocations awaiting approval"});
});
