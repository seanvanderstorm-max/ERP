import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHR Weekly outcomes \u00b7 Daily field reports awaiting submission", async () => {
  await checkWeekOutcomes("field-draft-open", "draft", null);
});
