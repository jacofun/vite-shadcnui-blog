import { TradeError } from "./trading.js";

// Read-only OSS client for the signal function's decision archive.
// Unset SIGNAL_ARCHIVE_OSS_* leaves trading/signals/decisions on the private content bucket.
const ARCHIVE_FIELDS = ["SIGNAL_ARCHIVE_OSS_BUCKET", "SIGNAL_ARCHIVE_OSS_REGION", "SIGNAL_ARCHIVE_OSS_ENDPOINT"];
const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const REGION_NAME = /^[a-z]{2}(?:-[a-z0-9]+)+$/;

const setting = (env, name) => env[name]?.trim() || "";
const fail = (message) => {
  throw new TradeError(503, "SIGNAL_ARCHIVE_CONFIG", message);
};

export function signalArchiveConfigured(env = process.env) {
  return ARCHIVE_FIELDS.some((name) => setting(env, name));
}

function normalizeRegion(value) {
  const region = value.replace(/^oss-/, "");
  if (!REGION_NAME.test(region)) fail("SIGNAL_ARCHIVE_OSS_REGION 配置无效。");
  return `oss-${region}`;
}

function normalizeEndpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail("SIGNAL_ARCHIVE_OSS_ENDPOINT 必须是 HTTPS 根地址。");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    fail("SIGNAL_ARCHIVE_OSS_ENDPOINT 必须是 HTTPS 根地址。");
  }
  return url.origin;
}

function archiveCredentials(env, credentials = {}) {
  // Same sources as the private content store: FC request credentials, then ALIBABA_CLOUD_*.
  const accessKeyId = credentials.accessKeyId || env.ALIBABA_CLOUD_ACCESS_KEY_ID;
  const accessKeySecret = credentials.accessKeySecret || env.ALIBABA_CLOUD_ACCESS_KEY_SECRET;
  const stsToken = credentials.stsToken || credentials.securityToken || env.ALIBABA_CLOUD_SECURITY_TOKEN;
  if (!accessKeyId || !accessKeySecret) {
    throw new TradeError(503, "STORAGE_CREDENTIALS_MISSING", "OSS content credentials are not configured");
  }
  return { accessKeyId, accessKeySecret, ...(stsToken ? { stsToken } : {}) };
}

function objectName(path) {
  return path.replace(/^\/+/, "");
}

function ossStatus(error) {
  return error?.status || error?.statusCode || error?.res?.status;
}

function isOssMissing(error) {
  return error?.code === "NoSuchKey" || ossStatus(error) === 404;
}

export async function createSignalArchiveStore({ env = process.env, credentials = {}, sdk, client } = {}) {
  if (!signalArchiveConfigured(env)) return null;
  const bucket = setting(env, "SIGNAL_ARCHIVE_OSS_BUCKET");
  const regionInput = setting(env, "SIGNAL_ARCHIVE_OSS_REGION");
  if (!bucket || !regionInput) {
    fail("请同时配置 SIGNAL_ARCHIVE_OSS_BUCKET 与 SIGNAL_ARCHIVE_OSS_REGION，或全部留空以继续读取私有内容 Bucket。");
  }
  if (!BUCKET_NAME.test(bucket)) fail("SIGNAL_ARCHIVE_OSS_BUCKET 配置无效。");
  const region = normalizeRegion(regionInput);
  const endpoint = setting(env, "SIGNAL_ARCHIVE_OSS_ENDPOINT")
    ? normalizeEndpoint(setting(env, "SIGNAL_ARCHIVE_OSS_ENDPOINT"))
    : `https://${region}.aliyuncs.com`;
  const ossCredentials = archiveCredentials(env, credentials);
  const OSS = sdk || (client ? null : (await import("ali-oss")).default);
  const oss = client || new OSS({
    bucket,
    region,
    endpoint,
    authorizationV4: false,
    secure: true,
    timeout: 15_000,
    ...ossCredentials,
  });

  return {
    async listJsonPaths(pathPrefix, { cursor, limit }) {
      const prefix = objectName(pathPrefix);
      const result = await oss.listV2({ prefix, "max-keys": limit, continuationToken: cursor });
      return {
        paths: (result.objects || []).map((item) => item.name)
          .filter((name) => name.startsWith(prefix) && name.endsWith(".json"))
          .map((name) => `/${name}`),
        nextCursor: result.isTruncated ? result.nextContinuationToken : null,
      };
    },
    async readJson(path, { missing } = {}) {
      try {
        const result = await oss.get(objectName(path));
        return JSON.parse(Buffer.from(result.content).toString("utf8"));
      } catch (error) {
        if (missing !== undefined && isOssMissing(error)) return structuredClone(missing);
        if (error instanceof SyntaxError) {
          throw new TradeError(503, "SIGNAL_ARCHIVE_UNAVAILABLE", "信号决策归档暂不可读。");
        }
        throw error;
      }
    },
  };
}
