import { MongoClient, type Collection } from "mongodb";

import { isCacheFresh, isCacheVersionCurrent, CACHE_SCHEMA_VERSION } from "@/lib/request-cache";
import { getEnv } from "@/lib/env";
import type { ExtractionSource, StudentProfile } from "@/features/counselor-input/types";
import type { RankedCollege, ScorecardSource } from "@/features/college-search/types";

function getMongoUri(): string | undefined {
  return getEnv().MONGODB_URI;
}

function getDbName(): string {
  return getEnv().MONGODB_DB_NAME;
}

// The Node driver's default serverSelectionTimeoutMS is 30000ms — confirmed
// in production Vercel logs as the exact cause of the 31-32s delay
// (MongoServerSelectionError / SSL alert 80, Atlas unreachable from the
// serverless host). Capping this bounds the worst case to ~2.5s instead,
// after which the try/catch fallbacks already in place below take over.
const MONGO_CLIENT_OPTIONS = {
  serverSelectionTimeoutMS: 2500,
  connectTimeoutMS: 2500,
  socketTimeoutMS: 10000,
};

let clientPromise: Promise<MongoClient> | null = null;

declare global {
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

function getClientPromise(): Promise<MongoClient> {
  const mongoUri = getMongoUri();
  if (!mongoUri) {
    throw new Error("MONGODB_URI is not set");
  }

  if (getEnv().NODE_ENV === "development") {
    if (!global._mongoClientPromise) {
      global._mongoClientPromise = new MongoClient(mongoUri, MONGO_CLIENT_OPTIONS).connect();
    }
    return global._mongoClientPromise;
  }

  if (!clientPromise) {
    clientPromise = new MongoClient(mongoUri, MONGO_CLIENT_OPTIONS).connect();
  }
  return clientPromise;
}

/** Returns true when a MONGODB_URI is configured for this environment. */
export function isMongoConfigured(): boolean {
  return Boolean(getMongoUri());
}

export async function getDb() {
  const client = await getClientPromise();
  return client.db(getDbName());
}

export interface CachedCollegeList {
  requestHash: string;
  profile: StudentProfile;
  colleges: RankedCollege[];
  counselorName: string | null;
  extractionSource: ExtractionSource;
  scorecardSource: ScorecardSource;
  createdAt: Date;
  hitCount: number;
  /** See CACHE_SCHEMA_VERSION in request-cache.ts. Optional because documents
   * written before this field existed won't have it — which correctly makes
   * them a version mismatch (treated as a miss) rather than an error. */
  cacheSchemaVersion?: number;
}

let indexesEnsured: Promise<void> | null = null;

/**
 * Memoized so the (idempotent) index creation only runs once per server
 * process instead of once per request. Uses a partial index — scoped to
 * documents that actually have requestHash set — so retrofitting this
 * uniqueness constraint doesn't fail against legacy documents saved before
 * caching existed (which would otherwise collide on a shared `null` value).
 * Never rejects: an index failure degrades to "no dedup index" rather than
 * breaking every future cache lookup for the life of the process.
 */
function ensureCollegeListIndexes(collection: Collection<CachedCollegeList>): Promise<void> {
  if (!indexesEnsured) {
    indexesEnsured = collection
      .createIndex(
        { requestHash: 1 },
        { unique: true, partialFilterExpression: { requestHash: { $exists: true } } }
      )
      .then(() => undefined)
      .catch((error) => {
        console.error("Failed to ensure college_lists requestHash index:", error);
      });
  }
  return indexesEnsured;
}

export async function getCollegeListsCollection(): Promise<Collection<CachedCollegeList>> {
  const db = await getDb();
  const collection = db.collection<CachedCollegeList>("college_lists");
  // Not awaited: findOne/updateOne work fine before the index finishes
  // building, so there's no reason to block every request on it — it only
  // needs to happen once per warm container, off the hot path.
  void ensureCollegeListIndexes(collection);
  return collection;
}

/**
 * Looks up a previously-generated result by content hash of the student
 * notes. Returns null on a miss, a stale hit, a version mismatch (the result
 * was written under an older CACHE_SCHEMA_VERSION — see request-cache.ts),
 * or any Mongo error, so a cache problem degrades to a normal fresh
 * generation rather than failing the request.
 */
export async function findFreshCachedResult(
  requestHash: string,
  ttlMs: number
): Promise<CachedCollegeList | null> {
  try {
    const collection = await getCollegeListsCollection();
    const doc = await collection.findOne({ requestHash });
    if (!doc || !isCacheFresh(doc.createdAt, ttlMs) || !isCacheVersionCurrent(doc.cacheSchemaVersion)) {
      return null;
    }

    // Not awaited: a hit-count increment is telemetry, not something the
    // client needs to wait on before getting their (already-fetched) result.
    collection.updateOne({ requestHash }, { $inc: { hitCount: 1 } }).catch((error) => {
      console.error("Failed to increment cache hit count:", error);
    });
    return doc;
  } catch (error) {
    console.error("MongoDB cache lookup failed, proceeding without cache:", error);
    return null;
  }
}

/**
 * Upserts by requestHash (rather than always inserting) so a reviewer
 * re-submitting identical notes after the cache TTL expires refreshes the
 * same document instead of accumulating duplicate rows.
 */
export async function upsertCachedResult(
  requestHash: string,
  data: Omit<CachedCollegeList, "requestHash" | "createdAt" | "hitCount">
): Promise<boolean> {
  try {
    const collection = await getCollegeListsCollection();
    await collection.updateOne(
      { requestHash },
      {
        $set: { ...data, requestHash, createdAt: new Date(), cacheSchemaVersion: CACHE_SCHEMA_VERSION },
        $setOnInsert: { hitCount: 0 },
      },
      { upsert: true }
    );
    return true;
  } catch (error) {
    console.error("Failed to persist college list to MongoDB:", error);
    return false;
  }
}
