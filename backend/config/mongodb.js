import { MongoClient } from "mongodb";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.resolve(__dirname, "../.env");
dotenv.config({ path: ENV_PATH });

const DB_NAME = (process.env.MONGODB_DB_NAME || "jarvis_ai").trim();

// Reuse MongoClient across invocations (recommended for Vercel serverless & Node.js)
let cachedClient = null;
let cachedDb = null;
let connectPromise = null;
let lastErrorMessage = null;
let indexesEnsured = false;

function getUri() {
  if (!process.env.VERCEL && !process.env.MONGODB_URI) {
    dotenv.config({ path: ENV_PATH });
  }
  return (process.env.MONGODB_URI || "").trim();
}

export function isMongoConfigured() {
  const uri = getUri();
  return uri.startsWith("mongodb://") || uri.startsWith("mongodb+srv://");
}

async function ensureIndexes(db) {
  if (indexesEnsured) return;
  indexesEnsured = true;
  try {
    await Promise.all([
      db.collection("users").createIndex({ key: 1 }, { unique: true }),
      db.collection("conversations").createIndex({ userKey: 1, id: 1 }, { unique: true }),
      db.collection("conversations").createIndex({ userKey: 1, updatedAt: -1 }),
      db.collection("direct_messages").createIndex({ threadKey: 1, timestamp: 1 }),
      db.collection("direct_messages").createIndex({ id: 1 }, { unique: true }),
      db.collection("scheduled_messages").createIndex({ id: 1 }, { unique: true }),
      db.collection("scheduled_messages").createIndex({ deliverAt: 1 }),
      db.collection("scheduled_messages").createIndex({ fromKey: 1, deliverAt: 1 }),
      db.collection("typing_status").createIndex({ threadKey: 1, userKey: 1 }, { unique: true }),
      db.collection("ai_logs").createIndex({ timestamp: -1 }),
      db.collection("ai_logs").createIndex({ userKey: 1, timestamp: -1 }),
    ]);
  } catch (err) {
    console.warn("[JARVIS MongoDB] Index setup warning:", err?.message);
  }
}

/**
 * Connect lazily and return the MongoDB Db handle, or null if unavailable.
 * Never crashes the server if MongoDB is temporarily unreachable.
 */
export async function getDb() {
  const uri = getUri();
  if (!isMongoConfigured()) {
    lastErrorMessage = "MONGODB_URI is not configured.";
    return null;
  }

  if (cachedDb) return cachedDb;
  if (connectPromise) return connectPromise;

  connectPromise = (async () => {
    try {
      const client = new MongoClient(uri, {
        maxPoolSize: 5,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 6000,
        connectTimeoutMS: 6000,
      });
      await client.connect();
      const db = client.db(DB_NAME);
      await db.command({ ping: 1 });
      await ensureIndexes(db);

      cachedClient = client;
      cachedDb = db;
      lastErrorMessage = null;
      return db;
    } catch (err) {
      lastErrorMessage = err?.message || "Connection failed";
      console.error("[JARVIS MongoDB] Connection error:", lastErrorMessage);
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

/**
 * Live database status for GET /api/health and diagnostics (never leaks URI/password).
 */
export async function getMongoStatus() {
  if (!isMongoConfigured()) {
    return { configured: false, connected: false, dbName: DB_NAME, mode: "local-fallback" };
  }
  const db = await getDb();
  if (!db) {
    return {
      configured: true,
      connected: false,
      dbName: DB_NAME,
      mode: "local-fallback",
      error: lastErrorMessage || "Unable to connect",
    };
  }
  return {
    configured: true,
    connected: true,
    dbName: DB_NAME,
    mode: "mongodb",
  };
}

export async function closeMongo() {
  if (cachedClient) {
    await cachedClient.close();
    cachedClient = null;
    cachedDb = null;
    indexesEnsured = false;
  }
}
