// Black-box tests: they start the real server with fake settings and call it over HTTP.
// No database or MQTT broker is needed, because every case below is decided before
// the server touches Supabase or MQTT.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3100 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_SECRET = "secret-used-only-by-the-test-suite-0123456789";

const fakeEnv = {
  ...process.env,
  PORT: String(PORT),
  APP_JWT_SECRET: TEST_SECRET,
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_SERVICE_ROLE_KEY: "fake-key-for-tests",
  MQTT_URL: "mqtt://127.0.0.1:1",
  MQTT_TOPIC: "copd/test/data",
};

let server;

// Same format as the backend's signToken(): base64url(payload) + "." + HMAC-SHA256 signature.
function makeToken(payload, secret) {
  const b64url = (buf) => buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const signature = b64url(crypto.createHmac("sha256", secret).update(body).digest());
  return `${body}.${signature}`;
}

async function post(url, body) {
  const res = await fetch(BASE + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

before(async () => {
  server = spawn("node", ["index.js"], { cwd: backendDir, env: fakeEnv, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start in 15 s")), 15000);
    server.stdout.on("data", (chunk) => {
      if (String(chunk).includes("RUNNING ON PORT")) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.on("exit", (code) => reject(new Error(`server exited early with code ${code}`)));
  });
});

after(() => {
  if (server) server.kill();
});

test("refuses to start when APP_JWT_SECRET is missing", () => {
  const env = { ...fakeEnv, PORT: String(PORT + 1000) };
  delete env.APP_JWT_SECRET;
  const result = spawnSync("node", ["index.js"], { cwd: backendDir, env, encoding: "utf8", timeout: 15000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /APP_JWT_SECRET is not set/);
});

test("GET /health answers OK", async () => {
  const res = await fetch(`${BASE}/health`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.status, "OK");
  assert.equal(json.mqtt_topic, "copd/test/data");
});

test("sign-up cannot create an admin account", async () => {
  const { status, json } = await post("/api/auth/register", {
    email: "someone@example.com",
    password: "abcdef123",
    full_name: "Someone",
    role: "admin",
  });
  assert.equal(status, 400);
  assert.equal(json.error, "INVALID_ROLE");
});

test("sign-up rejects missing fields and short passwords", async () => {
  const noName = await post("/api/auth/register", { email: "a@example.com", password: "abcdef123" });
  assert.equal(noName.status, 400);
  assert.equal(noName.json.error, "MISSING_FIELDS");

  const shortPassword = await post("/api/auth/register", { email: "a@example.com", password: "123", full_name: "A" });
  assert.equal(shortPassword.status, 400);
  assert.equal(shortPassword.json.error, "MISSING_FIELDS");
});

test("a protected route needs a token", async () => {
  const res = await fetch(`${BASE}/api/me`);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, "UNAUTHORIZED");
});

test("a token signed with the old hard-coded default secret is rejected", async () => {
  const forged = makeToken({ user_id: "U1", role: "admin" }, "COPD_REAL_AUTH_SECRET_CHANGE_THIS_IN_RENDER");
  const res = await fetch(`${BASE}/api/me`, { headers: { Authorization: `Bearer ${forged}` } });
  assert.equal(res.status, 401);
});

test("an expired token is rejected even with a valid signature", async () => {
  const expired = makeToken({ user_id: "U1", role: "patient", exp: Date.now() - 60000 }, TEST_SECRET);
  const res = await fetch(`${BASE}/api/me`, { headers: { Authorization: `Bearer ${expired}` } });
  assert.equal(res.status, 401);
});
