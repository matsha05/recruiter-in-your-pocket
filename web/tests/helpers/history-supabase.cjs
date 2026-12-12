// Loopback-only provider for launch:redteam. Start empty. Only the app's
// receipt claim can create a report that history or the detail route can read.
const { createServer } = require("node:http");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");

async function startHistoryFixture() {
  const user = {
    id: randomUUID(), email: "history@example.test", aud: "authenticated",
    role: "authenticated", user_metadata: { first_name: "Riley" }, app_metadata: {},
  };
  const reports = new Map();
  let session = null;

  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      if (req.method === "POST" && pathname === "/auth/v1/verify") {
        if (body.email !== user.email || body.token !== "12345678" || body.type !== "email") {
          return send(400, { message: "Unexpected test sign-in" });
        }
        const now = Math.floor(Date.now() / 1000);
        const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
        const claims = { sub: user.id, role: user.role, aud: user.aud, iat: now, exp: now + 3600, session_id: randomUUID() };
        session = [encode({ alg: "HS256", typ: "JWT" }), encode(claims), encode("fixture")].join(".");
        return send(200, { user, access_token: session, token_type: "bearer", refresh_token: randomUUID(), expires_in: 3600 });
      }
      const admin = req.headers.apikey === "riyp-local-test-only";
      const signedIn = session && req.headers.authorization === `Bearer ${session}`;
      if (pathname === "/auth/v1/user" && signedIn) return send(200, user);
      if (pathname === "/auth/v1/logout" && signedIn && req.method === "POST") {
        session = null;
        return send(204);
      }
      if (pathname.startsWith("/auth/") || (!signedIn && !admin)) return send(401, { message: "No session" });
      if (pathname === "/rest/v1/rpc/claim_anonymous_report_receipt" && req.method === "POST" && admin) {
        if (!session || body.p_user_id !== user.id || !body.p_receipt_hash || !body.p_report_json || !body.p_report_id) {
          return send(400, { message: "Invalid claim" });
        }
        const prior = reports.get(body.p_receipt_hash);
        if (prior) return send(200, [{ status: "idempotent", report_id: prior.id }]);
        const row = { id: body.p_report_id };
        for (const key of ["user_id", "report_json", "score", "score_label", "target_role", "created_at",
          "resume_preview", "evidence_json", "evidence_version"]) row[key] = body[`p_${key}`];
        reports.set(body.p_receipt_hash, row);
        return send(200, [{ status: "created", report_id: row.id }]);
      }
      if (req.method === "GET" && pathname === "/rest/v1/reports") {
        if (searchParams.get("user_id") !== `eq.${user.id}`) return send(403, { message: "Wrong owner" });
        const id = searchParams.get("id");
        const columns = searchParams.get("select").split(",");
        const rows = [...reports.values()].filter(row => !id || id === `eq.${row.id}`);
        return send(200, rows.map(row => Object.fromEntries(columns.map(key => {
          // Mirror the JSON projections used by My reports, including an empty cards array.
          const [alias, projection] = key.split(":");
          if (!projection) return [key, row[key] ?? null];
          const value = projection.split(/->>?/).reduce((item, field) => item?.[field], row);
          return [alias, value ?? null];
        }))));
      }
      if (req.method === "GET" && ["/rest/v1/passes", "/rest/v1/user_usage"].includes(pathname)) return send(200, []);
      return send(404, { message: "Unsupported local provider request" });
    } catch {
      return send(400, { message: "Invalid local provider request" });
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: server.address().port, close: () => server.close() };
}

module.exports = { startHistoryFixture };
