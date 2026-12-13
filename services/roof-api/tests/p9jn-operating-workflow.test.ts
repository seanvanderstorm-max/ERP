import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JN Time to convert an accepted contract to a job", async () => {
  await checkBaseline("contract-accepted-to-converted", {"from": "accepted", "to": "converted", "title": "Time to convert an accepted contract to a job"});
});
