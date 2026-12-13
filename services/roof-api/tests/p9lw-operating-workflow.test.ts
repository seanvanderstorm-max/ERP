import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LW Cost changes awaiting review", async () => {
  await checkBaseline("change-in-review-open", {"from": "in_review", "to": null, "title": "Cost changes awaiting review"});
});
