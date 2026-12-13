import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LA Installed progress awaiting verification", async () => {
  await checkBaseline("progress-in-review-open", {"from": "in_review", "to": null, "title": "Installed progress awaiting verification"});
});
