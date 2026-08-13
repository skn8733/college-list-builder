# College List Builder

An AI workspace for college counselors: paste free-form notes about a student, extract a
structured profile, query real U.S. Department of Education admissions data, and generate a
counselor-branded Safety / Target / Reach PDF report.

## Architecture

```
                         ┌─────────────────────────┐
                         │   Counselor Workspace    │
                         │   src/app/page.tsx       │
                         └────────────┬─────────────┘
                                      │ 1. Free-form notes
                                      ▼
                    ┌──────────────────────────────────┐
                    │  POST /api/generate-list          │
                    │  src/app/api/generate-list/route  │
                    └───────┬───────────────┬───────────┘
                            │               │
             2. Parse notes │               │ 0. Cache lookup (awaited,
                            │               │    capped at 2.5s) first;
                            │               │    write scheduled via
                            │               │    after() post-response
                            ▼               ▼
              ┌─────────────────────┐   ┌──────────────────────────┐
              │  src/lib/llm.ts     │   │  src/lib/mongodb.ts       │
              │  LLM JSON parser    │   │  college_lists collection │
              │  ↳ shape guard      │   │  (cache + persistence,    │
              │  ↳ heuristic        │   │   keyed on requestHash)   │
              │    fallback         │   └──────────────────────────┘
              └──────────┬──────────┘
                         │ StudentProfile
                         │ 3. Fetch + rank colleges
                         ▼
     ┌───────────────────────────────────────────────────┐
     │        src/features/college-search                │
     │  services/scorecard.ts  → US College Scorecard API │
     │        ↳ mock dataset fallback                     │
     │  services/ranker.ts     → Safety/Target/Reach + why │
     └───────────────────────┬───────────────────────────┘
                              │ RankedCollege[]
                              ▼
              ┌────────────────────────────────────┐
              │   Counselor Workspace (client)      │
              │   InferredBadges (editable) ─────►  re-rank in browser
              │   CollegeResultsTable (tabs by tier) │
              │   PdfDownloadButton                  │
              └───────────────┬──────────────────────┘
                               │ 5. Export
                               ▼
                 ┌──────────────────────────────┐
                 │ src/features/pdf-exporter      │
                 │ @react-pdf/renderer template   │
                 └──────────────────────────────┘
```

## Engineering trade-offs

- **LLM is a parser, never a data source.** `src/lib/llm.ts` only ever turns free-form counselor
  notes into a `StudentProfile` JSON shape. All admissions statistics (SAT percentiles, acceptance
  rates, tuition) come exclusively from `src/features/college-search/services/scorecard.ts`, never
  from the LLM, so the model cannot hallucinate a school's numbers.
- **Deterministic fallbacks for infrastructure failures, not for "no matches."** The LLM extractor
  and the Scorecard client fall back to synthetic, deterministic logic (a regex/keyword heuristic
  parser, and a bundled mock college dataset) whenever an API key is missing, the request errors, or
  it times out (7s, via `AbortController`, on both the Scorecard and the LLM call) — the app stays
  fully demoable with zero configured API keys. But a _successful_ Scorecard call that legitimately
  matches zero schools (either no raw results, or results that all get filtered out by a strict
  budget/SAT-floor constraint — see below) is reported as `"empty"`, not silently backfilled with
  unrelated mock schools — the UI shows an actionable "try broadening your filters" message instead,
  since substituting out-of-state synthetic schools for a real, narrow query would misrepresent them
  as if they matched. A mock-fallback result is also never cached (see below), since it reflects a
  transient condition that may already be resolved by the next request.
- **The LLM's response shape is validated, not just its field types.** Every field in the extraction
  schema is optional/nullable (see below), which means a response sharing _none_ of the expected keys
  would otherwise still "validate." That happened in practice: a command-phrased prompt ("Find a
  college in Rhode Island...") got the model to answer literally with `{ colleges: [...] }` — a
  hallucinated real school — instead of extracting fields. `looksLikeProfileResponse()` rejects any
  response matching none of the expected top-level keys, forcing the heuristic fallback instead of
  silently accepting an empty-looking "successful" extraction.
- **Scorecard queries fetch percentile ranges, not just an average.** `fields=` requests the SAT
  25th/75th percentile fields (reading + math) the ranker uses for range-based Safety/Target/Reach
  classification, alongside the single `sat_scores.average.overall` value as supplementary display
  data — plus admission rate and tuition. `school.ownership` and `latest.student.size` are omitted;
  neither is read anywhere downstream. Multi-state queries (e.g. CA and TX) go out as one request with
  `school.state=CA,TX` rather than one request per state — simpler and cheaper on API quota, at the
  cost of the two states sharing one page of results rather than each getting its own full page;
  sorting by `latest.student.size:desc` keeps that shared page reasonably balanced across states
  (~67/33 in testing) instead of one state's schools crowding out the other entirely.
- **Budget and school-selectivity filters are extracted from notes, not just admissions stats.**
  `maxTuition` ("tuition under $1,000", "budget $25k") and `minAverageSat` ("average SAT over 1590" —
  a school-level floor, distinct from the student's own `sat` field) go out as native Scorecard
  `__range` query params, with a client-side `applyStrictFilters()` safety net behind them: a school
  with unknown tuition or average SAT is excluded rather than assumed to qualify, since a "strictly
  under budget" request can't be confirmed against missing data.
- **Major relevance is a soft filter, never a hard "has this program" claim.** `preferredMajors` maps
  to one of ~35 broad Scorecard `program_percentage` categories (e.g. "nursing" → "health") via
  `MAJOR_TO_PROGRAM_CATEGORY` in `scorecard.ts`. A school reporting a confirmed 0% in every requested
  category is excluded (this is how Caltech — 0% health-related degrees — stopped appearing for
  nursing searches); a school with unknown data is kept, since missing data isn't confirmed
  irrelevance. The 2-digit category is too broad to prove a school offers a *specific* major, so the
  rationale is deliberately hedged ("awards roughly 11% of degrees in fields related to nursing"),
  never "has a nursing program." Net price after aid, 4-year completion rate, and median earnings
  10 years post-grad are fetched and displayed alongside admission rate/tuition for the same reason
  sticker tuition alone was misleading for financial-aid cases — all three are real Scorecard fields,
  not derived estimates.
- **Ranking runs twice, on purpose.** The initial Safety/Target/Reach classification happens
  server-side in the API route. When a counselor edits an inferred badge (e.g. corrects the SAT
  score), `rankColleges` — a pure, dependency-free function — re-runs entirely in the browser against
  the already-fetched college list, so edits feel instant and never re-hit the Scorecard API or the LLM.
- **Route handlers stay thin.** `src/app/api/generate-list/route.ts` only orchestrates: parse
  request → extract profile → fetch colleges → rank → optionally persist. All business logic lives in
  testable pure functions inside `src/features/*/services`.
- **MongoDB persistence is best-effort and off the response's critical path.** If `MONGODB_URI` isn't
  set, or the write fails, the API still returns a full response — persistence is a side effect, not
  a requirement for the counselor workflow to function. Two production-latency issues came from this
  connection specifically: the Node driver's default `serverSelectionTimeoutMS` is 30 seconds, so an
  unreachable Atlas cluster (confirmed in production: a `MongoServerSelectionError` from an
  IP-allowlist mismatch) silently stalled every request for ~31s before falling through to the
  fallback path — capped to 2.5s (`MONGO_CLIENT_OPTIONS` in `src/lib/mongodb.ts`) so a bad connection
  fails fast instead. And the cache write on a miss was `await`ed before responding even though the
  client doesn't need it — it's now scheduled via Next's `after()` (backed by Vercel's `waitUntil` in
  production) so the response goes out as soon as the college list is computed, while the write still
  reliably completes afterward instead of risking cutoff like a bare fire-and-forget call would.
  Index creation and cache hit-count increments are similarly fire-and-forget, off the hot path.
- **Identical requests are deduplicated and cached, not just persisted.** `college_lists` is keyed by
  a content hash of the (normalized) student notes (`src/lib/request-cache.ts`), with a 24-hour TTL.
  A repeat submission — a reviewer re-clicking "Generate," a quick-start template reused across
  sessions — is served straight from Mongo (~50–150ms) instead of re-running the LLM call and the
  Scorecard fetch (~1–3s combined), and skips writing a duplicate row. The lookup is upsert-based on
  `requestHash` with a partial unique index (scoped to documents that have the field, so it doesn't
  collide with pre-caching legacy rows), and any cache error degrades to a normal fresh generation
  rather than failing the request.
- **The cache carries a schema version, so shipping a logic change is safe by default.** The hash key
  is only a fingerprint of the input text — it has no idea when ranking, extraction, or filtering
  *logic* changes underneath it, so a stale-but-unexpired cache entry could otherwise keep serving a
  pre-fix result for up to 24h after a deploy (this happened once, mid-development, and required
  manually deleting the entry). Every cached document now stores the `CACHE_SCHEMA_VERSION` it was
  written under (`src/lib/request-cache.ts`); a mismatch on lookup — including a legacy document from
  before this field existed — is treated exactly like a TTL-expired entry: ignored, and naturally
  overwritten by the next fresh generation. Bump that one constant whenever a change would make an
  already-cached result wrong (a ranking change, a new extracted field, a filter change); no manual
  cache-clearing needed before shipping.

## Privacy & de-identification

- The app never requests or stores real student identifiers. All example prompts, templates, and
  test fixtures use fictional names (e.g. "Jane Doe", "John Smith", "Alex Rivera").
- Counselors are responsible for ensuring any notes pasted into the workspace do not contain real
  student PII; the header banner reinforces "Synthetic Student Data Only" as a workflow reminder.
- Generated PDF reports and MongoDB documents store only the structured profile fields the app
  itself defines (GPA, SAT, states, majors, aid need, preferences, tuition/SAT-floor filters) — no
  free-text notes are persisted.

## Local development

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). The app works immediately with no environment
variables set — it uses the heuristic note parser and the mock college dataset.

To enable live data sources, copy the keys in `.env.local` and fill in:

- `MONGODB_URI` — MongoDB Atlas connection string, for persisting generated lists.
- `COLLEGE_SCORECARD_API_KEY` — from [api.data.gov](https://api.data.gov/signup/), for live
  admissions data.
- `LLM_API_KEY` — an OpenAI-compatible key (Groq, Gemini Flash via OpenAI-compat endpoint, etc.) for
  LLM-based note parsing.

### Testing

```bash
npm test
# or
npx vitest run
```

231 tests across four files:

- `__tests__/llm-parser.test.ts` — the heuristic student-note parser, LLM-response normalization
  (null-tolerant fields, off-schema shape rejection), and a data-driven matrix covering all 50 states
  (both full-name and abbreviation forms, including the 10 two-word states like "Rhode Island" and
  "West Virginia") plus combined multi-state sentences and budget/SAT-floor extraction.
- `__tests__/scorecard.test.ts` — Scorecard URL construction (range filters, state-balance sort,
  dynamic program-category fields), `resolveProgramCategories`, `applyStrictFilters` (budget/SAT
  bounds and major-relevance exclusion), and every `fetchColleges` outcome (missing key, network
  error, zero raw results, results filtered to zero, a successful match, and the end-to-end
  Caltech/nursing major-relevance regression) mapping to the right `api`/`mock`/`empty` source.
- `__tests__/scorecard-ranker.test.ts` — the Safety/Target/Reach ranking engine, including colleges
  with missing SAT/admission data, fit-based sort ordering, and rationale personalization (major
  relevance, target-state match, affordability — verifying each fires only when it should).
- `__tests__/request-cache.test.ts` — request hashing, cache freshness, cache schema versioning
  (`isCacheVersionCurrent`), and the cache-write policy (`shouldCacheResult`: never cache a
  mock-fallback result, do cache `api`/`empty`).

### Build & lint

```bash
npm run build
npm run lint
```
