import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFC Weekly observations \u00b7 Variance explanations still in preparation", async () => {
  await checkWeekStays("variance-draft-open", "draft", null);
});
