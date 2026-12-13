import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JJ Viewed proposals declined", async () => {
  await checkBaseline("delivery-viewed-to-declined", {"from": "viewed", "to": "declined", "title": "Viewed proposals declined"});
});
