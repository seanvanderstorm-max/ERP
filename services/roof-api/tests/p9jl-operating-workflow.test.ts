import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JL Viewed proposals awaiting a decision", async () => {
  await checkBaseline("delivery-viewed-open", {"from": "viewed", "to": null, "title": "Viewed proposals awaiting a decision"});
});
