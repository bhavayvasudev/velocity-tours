// Never serialize driver errors: messages, stacks, topology addresses and URI
// options can contain credentials or infrastructure identifiers.
const errorNames = new Set([
  "Error", "TypeError", "RangeError", "AggregateError", "MongooseError",
  "MongooseServerSelectionError", "MongoServerSelectionError", "MongoNetworkError",
  "MongoNetworkTimeoutError", "MongoServerError", "MongoParseError",
  "MongoInvalidArgumentError", "MongoTopologyClosedError", "MongoNotConnectedError",
  "MongoOperationTimeoutError", "MongoPoolClearedError", "MongoPoolClosedError",
  "MongoWaitQueueTimeoutError", "MongoCompatibilityError", "MongoRuntimeError",
]);
const errorCodes = new Set([
  "ENOTFOUND", "EAI_AGAIN", "ENODATA", "ESERVFAIL", "EREFUSED", "ETIMEOUT", "ECANCELLED",
  "ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH",
  "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR", "ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE",
  "ERR_SSL_UNSAFE_LEGACY_RENEGOTIATION_DISABLED", "ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION",
  "ERR_SSL_WRONG_VERSION_NUMBER",
]);
const topologyTypes = new Set(["Unknown", "Single", "Sharded", "ReplicaSetNoPrimary", "ReplicaSetWithPrimary", "LoadBalanced"]);
const serverTypes = new Set(["Unknown", "Standalone", "Mongos", "PossiblePrimary", "RSPrimary", "RSSecondary", "RSArbiter", "RSOther", "RSGhost", "LoadBalancer"]);
const syscalls = new Set(["querySrv", "queryTxt", "getaddrinfo", "connect", "read", "write"]);

function summarizeDatabaseError(error) {
  const seen = new Set();
  const categories = new Set();
  const inspect = (value, depth = 0) => {
    if (!value || typeof value !== "object" || seen.has(value) || depth > 6) return undefined;
    seen.add(value);
    const name = errorNames.has(value.name) ? value.name : "Error";
    const code = Number.isSafeInteger(value.code) ? value.code : errorCodes.has(value.code) ? value.code : undefined;
    const message = typeof value.message === "string" ? value.message : "";
    if ([18, 8000].includes(code) || /authentication failed|bad auth|auth failed/i.test(message)) categories.add("authentication");
    if (code === 13) categories.add("authorization");
    if (/^E(?:NOTFOUND|AI_AGAIN|NODATA|SERVFAIL|REFUSED|TIMEOUT|CANCELLED)$/.test(code) || /querySrv|queryTxt|getaddrinfo/.test(value.syscall)) categories.add("dns");
    if (/TLS|SSL|CERT|ISSUER|SIGNATURE/.test(code) || /tls|ssl|certificate/i.test(message)) categories.add("tls");
    if (/^E(?:CONN|HOST|NET)/.test(code) || /MongoNetwork/.test(name)) categories.add("network");
    if (/TIMEOUT/.test(code) || /Timeout|ServerSelection/.test(name) || /timed? ?out/i.test(message)) categories.add("timeout");
    if (/Parse|InvalidArgument/.test(name)) categories.add("configuration");
    if (name === "MongoCompatibilityError") categories.add("compatibility");
    const result = { name, ...(code !== undefined ? { code } : {}) };
    if (syscalls.has(value.syscall)) result.syscall = value.syscall;
    const cause = inspect(value.cause, depth + 1);
    if (cause) result.cause = cause;
    if (Array.isArray(value.errors)) result.errors = value.errors.slice(0, 10).map((item) => inspect(item, depth + 1)).filter(Boolean);
    const topology = value.reason;
    if (topology?.servers instanceof Map) {
      result.topology = {
        type: topologyTypes.has(topology.type) ? topology.type : "Unknown",
        serverCount: topology.servers.size,
        // Deliberately discard the Map keys and each server's address.
        servers: [...topology.servers.values()].slice(0, 10).map((server) => ({
          type: serverTypes.has(server.type) ? server.type : "Unknown",
          ...(server.error ? { error: inspect(server.error, depth + 1) } : {}),
        })),
      };
    } else {
      const reason = inspect(topology, depth + 1);
      if (reason) result.reason = reason;
    }
    return result;
  };
  const summary = inspect(error) || { name: "Error" };
  return { categories: [...categories], error: summary };
}

function summarizeConnectionOptions(options = {}) {
  const result = {};
  for (const key of ["serverSelectionTimeoutMS", "connectTimeoutMS", "socketTimeoutMS", "timeoutMS", "family"]) {
    if (Number.isFinite(options[key])) result[key] = options[key];
  }
  for (const key of ["tls", "tlsAllowInvalidCertificates", "tlsAllowInvalidHostnames", "autoSelectFamily"]) {
    if (typeof options[key] === "boolean") result[key] = options[key];
  }
  return result;
}

module.exports = { summarizeDatabaseError, summarizeConnectionOptions };
