// Loaded before every test file (package.json "test"): the unit tests check each feature, so they run with the
// feature config fully open (every provider, model and section on, own keys). Tests of the site's real choices
// (features.test.ts) load config/features.yml themselves and pass it in, or call setFeatures.
import { openFeatures, setFeatures } from "../src/lib/features.ts";
import { setRetryWaits } from "../src/lib/llm.ts";

setFeatures(openFeatures());
setRetryWaits([]); // E23: no waits and no retries unless a test asks for them
