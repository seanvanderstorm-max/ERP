import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KM Approved supplier remedies awaiting resolution", async () => {
  await checkBaseline("case-accepted-open", {"from": "accepted", "to": null, "title": "Approved supplier remedies awaiting resolution"});
});
