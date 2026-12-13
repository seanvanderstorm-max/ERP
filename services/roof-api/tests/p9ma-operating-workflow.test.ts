import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MA Cost variances awaiting reviewer action", async () => {
  await checkBaseline("variance-in-review-open", {"from": "in_review", "to": null, "title": "Cost variances awaiting reviewer action"});
});
