import assert from "node:assert/strict";
import test from "node:test";

import { __test, createHandler } from "../index.js";
import { handleMarketSignalHistory } from "../market-signal-history.js";
import { createSignalArchiveStore } from "../signal-archive-store.js";

const contentId = "11111111-1111-4111-8111-111111111111";
const archiveId = "22222222-2222-4222-8222-222222222222";
const decisionRoot = "/private/.trading/owner/market-signals/records/trade-results/v1";
const decisionKey = (id) => `private/.trading/owner/market-signals/records/trade-results/v1/decisions/${id}.json`;
const outcomeKey = (id) => `private/.trading/owner/market-signals/records/trade-results/v1/outcomes/${id}/rebalance.json`;

function decisionRecord(analysisId) {
  const recordedAt = Date.UTC(2026, 11, 7, 0, 3, 30);
  return {
    schemaVersion: 1, recordType: "decision", analysisId, requestId: "fc", recordedAt,
    source: "automatic", symbol: "BTCUSDT", venue: "binance-spot", status: "candidate",
    lockedDecision: { targetPos: 0.785, executeWeight: 0.785, gateOn: true, h1Pos: 0.8, s: 1, volf: 0.318,
      moms: { d14: 1, d30: 1, d60: 1 }, ret60: 0.2, aboveMa200: true, asOfDay: "2026-12-06",
      fillAt: "2026-12-07T00:01:00.000Z", reason: "ok", catchUp: false },
    decision: { modelStatus: "candidate", modelDirection: "long", modelSummary: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。",
      reasons: [{ code: "target", message: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。" }] },
    market: { asOf: recordedAt, asOfDay: "2026-12-06", lastClose: 100000, latestPrice: 100100 },
    codeVersion: "commit", model: { name: "locked-tight-gate", promptVersion: "tight-and-gate-h1-lo-25" },
  };
}

class FakeOSS {
  constructor(options) {
    this.options = options;
    this.objects = new Map();
    this.lists = [];
    this.gets = [];
  }

  async listV2({ prefix, "max-keys": limit, continuationToken }) {
    this.lists.push({ prefix, limit, continuationToken });
    const keys = [...this.objects.keys()].filter((key) => key.startsWith(prefix) && (!continuationToken || key > continuationToken)).sort();
    const page = keys.slice(0, limit);
    return {
      objects: page.map((name) => ({ name })),
      isTruncated: keys.length > limit,
      nextContinuationToken: keys.length > limit ? page[page.length - 1] : undefined,
    };
  }

  async get(name) {
    this.gets.push(name);
    const content = this.objects.get(name);
    if (!content) throw Object.assign(new Error("missing"), { code: "NoSuchKey", status: 404 });
    return { content };
  }
}

function archiveEnv(extra = {}) {
  return {
    OSS_CONTENT_BUCKET: "website-private",
    OSS_CONTENT_REGION: "oss-cn-beijing",
    OSS_CONTENT_ENDPOINT: "https://oss-cn-beijing-internal.aliyuncs.com",
    ALIBABA_CLOUD_ACCESS_KEY_ID: "env-id",
    ALIBABA_CLOUD_ACCESS_KEY_SECRET: "env-secret",
    ...extra,
  };
}

test("signal archive store lists and reads the configured bucket, not the private content bucket", async () => {
  let client;
  class RecordingOSS extends FakeOSS {
    constructor(options) {
      super(options);
      client = this;
    }
  }
  const store = await createSignalArchiveStore({
    env: archiveEnv({
      SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive",
      SIGNAL_ARCHIVE_OSS_REGION: "ap-southeast-1",
    }),
    credentials: { accessKeyId: "fc-id", accessKeySecret: "fc-secret", securityToken: "fc-token" },
    sdk: RecordingOSS,
  });
  assert.equal(client.options.bucket, "signal-archive");
  assert.notEqual(client.options.bucket, "website-private");
  assert.equal(client.options.region, "oss-ap-southeast-1");
  assert.equal(client.options.endpoint, "https://oss-ap-southeast-1.aliyuncs.com");
  assert.equal(client.options.accessKeyId, "fc-id");
  assert.equal(client.options.accessKeySecret, "fc-secret");
  assert.equal(client.options.stsToken, "fc-token");
  assert.equal(client.options.secure, true);
  assert.equal(client.options.authorizationV4, false);
  client.objects.set(decisionKey(archiveId), Buffer.from(JSON.stringify(decisionRecord(archiveId))));
  client.objects.set(outcomeKey(archiveId), Buffer.from(JSON.stringify({
    status: "submitted", code: "SUBMITTED", side: "BUY", amount: "7850.00",
    order: { status: "FILLED", executedQty: "0.0785", quoteQty: "7850.00" },
  })));
  client.objects.set("private/.trading/owner/market-signals/records/trade-results/v1/decisions/notes.txt", Buffer.from("skip"));
  const contentStore = new Proxy({}, { get() { throw new Error("content store touched"); } });
  const timeline = await handleMarketSignalHistory({
    route: "trading/signals/decisions", body: {}, user: { role: "owner" },
    config: { privateRoot: "/private" }, contentStore, archiveStore: store,
  });
  assert.equal(timeline.entries.length, 1);
  assert.equal(timeline.entries[0].analysisId, archiveId);
  assert.equal(timeline.entries[0].outcome.side, "BUY");
  assert.equal(timeline.entries[0].outcome.amount, "7850.00");
  assert.deepEqual(client.lists.map((call) => call.prefix), [
    "private/.trading/owner/market-signals/records/trade-results/v1/decisions/",
  ]);
  assert.deepEqual(client.gets, [decisionKey(archiveId), outcomeKey(archiveId)]);
});

test("unset signal archive falls back to the content store and ignores the content bucket name", async () => {
  assert.equal(await createSignalArchiveStore({ env: archiveEnv(), sdk: FakeOSS }), null);
  assert.equal(await createSignalArchiveStore({
    env: archiveEnv({ SIGNAL_ARCHIVE_OSS_BUCKET: "  ", SIGNAL_ARCHIVE_OSS_REGION: "" }),
    sdk: FakeOSS,
  }), null);
  const contentStore = {
    async listJsonPaths() {
      return { paths: [`${decisionRoot}/decisions/${contentId}.json`], nextCursor: null };
    },
    async readJson(path, { missing } = {}) {
      if (path.endsWith(`/${contentId}.json`)) return decisionRecord(contentId);
      return missing === undefined ? null : structuredClone(missing);
    },
  };
  const timeline = await handleMarketSignalHistory({
    route: "trading/signals/decisions", body: {}, user: { role: "owner" },
    config: { privateRoot: "/private" }, contentStore,
  });
  assert.equal(timeline.entries[0].analysisId, contentId);
  assert.equal(timeline.entries[0].outcome, null);
});

test("signal archive configuration fails closed before opening a client", async () => {
  const reject = (env, code) => assert.rejects(createSignalArchiveStore({ env, sdk: FakeOSS, credentials: { accessKeyId: "id", accessKeySecret: "secret" } }), { code });
  await reject(archiveEnv({ SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive" }), "SIGNAL_ARCHIVE_CONFIG");
  await reject(archiveEnv({ SIGNAL_ARCHIVE_OSS_ENDPOINT: "https://oss-cn-beijing.aliyuncs.com" }), "SIGNAL_ARCHIVE_CONFIG");
  await reject(archiveEnv({ SIGNAL_ARCHIVE_OSS_BUCKET: "Bad_Bucket", SIGNAL_ARCHIVE_OSS_REGION: "cn-beijing" }), "SIGNAL_ARCHIVE_CONFIG");
  await reject(archiveEnv({
    SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive", SIGNAL_ARCHIVE_OSS_REGION: "cn-beijing",
    SIGNAL_ARCHIVE_OSS_ENDPOINT: "http://oss-cn-beijing.aliyuncs.com",
  }), "SIGNAL_ARCHIVE_CONFIG");
  await assert.rejects(createSignalArchiveStore({
    env: archiveEnv({ SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive", SIGNAL_ARCHIVE_OSS_REGION: "oss-cn-beijing", ALIBABA_CLOUD_ACCESS_KEY_ID: "", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "" }),
    sdk: FakeOSS,
  }), { code: "STORAGE_CREDENTIALS_MISSING" });
  let client;
  class RecordingOSS extends FakeOSS {
    constructor(options) {
      super(options);
      client = this;
    }
  }
  await createSignalArchiveStore({
    env: archiveEnv({
      SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive",
      SIGNAL_ARCHIVE_OSS_REGION: "oss-cn-hongkong",
      SIGNAL_ARCHIVE_OSS_ENDPOINT: "https://oss-cn-hongkong-internal.aliyuncs.com",
    }),
    sdk: RecordingOSS,
  });
  assert.equal(client.options.region, "oss-cn-hongkong");
  assert.equal(client.options.endpoint, "https://oss-cn-hongkong-internal.aliyuncs.com");
  assert.equal(client.options.accessKeyId, "env-id");
  assert.equal(client.options.stsToken, undefined);
});

function sessionHandler({ contentStore, createArchiveStore, env = {}, credentials }) {
  const runtime = {
    WEBAUTHN_ORIGIN: "https://yanxiao.me", WEBAUTHN_RP_ID: "yanxiao.me",
    SESSION_CURRENT_KEY: Buffer.alloc(32, 7).toString("base64url"), CDN_AUTH_KEY: "PrivateCdnKey123456",
    WEBAUTHN_CREDENTIAL_ID: "credential", WEBAUTHN_PUBLIC_KEY: Buffer.alloc(77, 9).toString("base64url"),
    PRIVATE_RESOURCE_ROOT: "/private", ...archiveEnv(), ...env,
  };
  const nowSeconds = 1_700_000_000;
  const config = __test.loadConfig(runtime);
  const cookie = `${config.cookieName}=${__test.encryptToken({
    kind: "session", sub: "owner", version: "1", csrf: "csrf-test", exp: nowSeconds + 300,
  }, config.currentSessionKey, (size) => Buffer.alloc(size, 1))}`;
  const handler = createHandler({ env: runtime, now: () => nowSeconds, contentStore, createArchiveStore });
  return (route, body = {}) => handler({
    method: "POST", path: `/api/private-auth/${route}`, credentials,
    headers: { origin: runtime.WEBAUTHN_ORIGIN, cookie, "x-csrf-token": "csrf-test" },
    body: JSON.stringify(body),
  });
}

test("website function routes decisions to the archive store and leaves other signal routes on the content store", async () => {
  const calls = [];
  const contentStore = {
    async listJsonPaths(prefix) {
      calls.push(prefix);
      if (prefix.includes("/decisions/")) {
        return { paths: [`${decisionRoot}/decisions/${contentId}.json`], nextCursor: null };
      }
      return { paths: [], nextCursor: null };
    },
    async readJson(path, { missing } = {}) {
      calls.push(path);
      if (path.endsWith(`/${contentId}.json`)) return decisionRecord(contentId);
      return structuredClone(missing);
    },
  };
  const unset = await sessionHandler({ contentStore })("trading/signals/decisions");
  assert.equal(unset.statusCode, 200, unset.body);
  assert.equal(JSON.parse(unset.body).entries[0].analysisId, contentId);
  const broken = await sessionHandler({
    contentStore, env: { SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive" },
  })("trading/signals/decisions");
  assert.equal(broken.statusCode, 503);
  assert.equal(JSON.parse(broken.body).code, "SIGNAL_ARCHIVE_CONFIG");
  const stillListed = await sessionHandler({
    contentStore, env: { SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive" },
  })("trading/signals/list");
  assert.equal(stillListed.statusCode, 200, stillListed.body);
  assert.deepEqual(calls, [
    `${decisionRoot}/decisions/`,
    `${decisionRoot}/decisions/${contentId}.json`,
    `${decisionRoot}/outcomes/${contentId}/rebalance.json`,
    "/private/.trading/owner/market-signals/index/",
  ]);
  let seen;
  const archiveStore = {
    async listJsonPaths(prefix) {
      assert.equal(prefix, `${decisionRoot}/decisions/`);
      return { paths: [`${decisionRoot}/decisions/${archiveId}.json`], nextCursor: null };
    },
    async readJson(path, { missing } = {}) {
      if (path.endsWith(`/${archiveId}.json`)) return decisionRecord(archiveId);
      if (path.endsWith("/rebalance.json")) return { status: "aligned", code: "ALIGNED" };
      return structuredClone(missing);
    },
  };
  const blockedContent = {
    async listJsonPaths() { throw new Error("content store listed decisions"); },
    async readJson() { throw new Error("content store read decisions"); },
  };
  const configured = await sessionHandler({
    contentStore: blockedContent,
    env: { SIGNAL_ARCHIVE_OSS_BUCKET: "signal-archive", SIGNAL_ARCHIVE_OSS_REGION: "oss-ap-southeast-1" },
    credentials: { accessKeyId: "fc-id", accessKeySecret: "fc-secret", securityToken: "fc-token" },
    createArchiveStore: async (args) => { seen = args; return archiveStore; },
  })("trading/signals/decisions");
  assert.equal(configured.statusCode, 200, configured.body);
  const timeline = JSON.parse(configured.body);
  assert.equal(timeline.entries.length, 1);
  assert.equal(timeline.entries[0].analysisId, archiveId);
  assert.equal(timeline.entries[0].outcome.code, "ALIGNED");
  assert.equal(seen.credentials.accessKeyId, "fc-id");
  assert.equal(seen.credentials.securityToken, "fc-token");
  assert.equal(seen.env.SIGNAL_ARCHIVE_OSS_BUCKET, "signal-archive");
  assert.equal(seen.env.OSS_CONTENT_BUCKET, "website-private");
});
