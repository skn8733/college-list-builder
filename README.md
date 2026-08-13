# College List Builder

An AI workspace for college counselors: paste free-form notes about a (synthetic) student, extract a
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
             2. Parse notes │               │ 0. Cache lookup by
                            │               │    hash(notes) first
                            ▼               ▼
              ┌─────────────────────┐   ┌──────────────────────────┐
              │  src/lib/llm.ts     │   │  src/lib/mongodb.ts       │
              │  LLM JSON parser    │   │  college_lists collection │
              │  ↳ heuristic        │   │  (cache + persistence,    │
              │    fallback         │   │   keyed on requestHash)   │
              └──────────┬──────────┘   └──────────────────────────┘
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
  it times out (7s, via `AbortController`) — the app stays fully demoable with zero configured API
  keys. But a *successful* Scorecard call that legitimately matches zero schools is reported as
  `"empty"`, not silently backfilled with unrelated mock schools — the UI shows an actionable "try
  broadening your filters" message instead, since substituting out-of-state synthetic schools for a
  real, narrow query would misrepresent them as if they matched. A mock-fallback result is also never
  cached (see below), since it reflects a transient condition that may already be resolved by the
  next request.
- **Scorecard queries fetch percentile ranges, not just an average.** `fields=` requests the SAT
  25th/75th percentile fields (reading + math) the ranker uses for range-based Safety/Target/Reach
  classification, alongside the single `sat_scores.average.overall` value as supplementary display
  data — plus admission rate and tuition. `school.ownership` and `latest.student.size` are omitted;
  neither is read anywhere downstream. Multi-state queries (e.g. CA and TX) go out as one request with
  `school.state=CA,TX` rather than one request per state — simpler and cheaper on API quota, at the
  cost of the two states sharing one page of results rather than each getting its own full page.
- **Ranking runs twice, on purpose.** The initial Safety/Target/Reach classification happens
  server-side in the API route. When a counselor edits an inferred badge (e.g. corrects the SAT
  score), `rankColleges` — a pure, dependency-free function — re-runs entirely in the browser against
  the already-fetched college list, so edits feel instant and never re-hit the Scorecard API or the LLM.
- **Route handlers stay thin.** `src/app/api/generate-list/route.ts` only orchestrates: parse
  request → extract profile → fetch colleges → rank → optionally persist. All business logic lives in
  testable pure functions inside `src/features/*/services`.
- **MongoDB persistence is best-effort.** If `MONGODB_URI` isn't set, or the write fails, the API
  still returns a full response — persistence is a side effect, not a requirement for the counselor
  workflow to function.
- **Identical requests are deduplicated and cached, not just persisted.** `college_lists` is keyed by
  a content hash of the (normalized) student notes (`src/lib/request-cache.ts`), with a 24-hour TTL.
  A repeat submission — a reviewer re-clicking "Generate," a quick-start template reused across
  sessions — is served straight from Mongo (~50–150ms) instead of re-running the LLM call and the
  Scorecard fetch (~1–3s combined), and skips writing a duplicate row. The lookup is upsert-based on
  `requestHash` with a partial unique index (scoped to documents that have the field, so it doesn't
  collide with pre-caching legacy rows), and any cache error degrades to a normal fresh generation
  rather than failing the request.

## Privacy & de-identification

- The app never requests or stores real student identifiers. All example prompts, templates, and
  test fixtures use fictional names (e.g. "Jane Doe", "John Smith", "Alex Rivera").
- Counselors are responsible for ensuring any notes pasted into the workspace do not contain real
  student PII; the header banner reinforces "Synthetic Student Data Only" as a workflow reminder.
- Generated PDF reports and MongoDB documents store only the structured profile fields the app
  itself defines (GPA, SAT, states, majors, aid need, preferences) — no free-text notes are persisted.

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
npx vitest run
```

Tests cover the heuristic student-note parser (`__tests__/llm-parser.test.ts`), the
Safety/Target/Reach ranking engine including colleges with missing SAT/admission data
(`__tests__/scorecard-ranker.test.ts`), and the request-hashing/cache-freshness logic
(`__tests__/request-cache.test.ts`).

### Build & lint

```bash
npm run build
npm run lint
```
