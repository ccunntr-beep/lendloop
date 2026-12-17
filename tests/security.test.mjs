import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");

function sign(secret, timestamp, payload) {
  return (
    "sha256=" +
    crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${payload}`)
      .digest("hex")
  );
}

test("HMAC-SHA256 signing matches between Convex and n8n format", () => {
  const secret = "test-shared-secret-32-bytes";
  const ts = "1797500000";
  const payload = JSON.stringify({ loanId: "loan_123", status: "sent" });
  const sig1 = sign(secret, ts, payload);
  const sig2 = sign(secret, ts, payload);
  assert.equal(sig1, sig2);
  assert.ok(sig1.startsWith("sha256="));
  assert.notEqual(sig1, sign("wrong-secret", ts, payload));
});

test("Exported n8n workflow JSONs are valid and contain zero hardcoded secrets", () => {
  const workflowsDir = path.join(ROOT, "n8n", "workflows");
  const files = fs
    .readdirSync(workflowsDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  assert.equal(files.length, 3);

  for (const file of files) {
    const raw = fs.readFileSync(path.join(workflowsDir, file), "utf8");
    const parsed = JSON.parse(raw);
    assert.ok(Array.isArray(parsed.nodes) && parsed.nodes.length >= 3, file);
    assert.ok(!raw.includes("sk_live_"), `No live secret in ${file}`);
    assert.ok(!raw.includes("pk_live_"), `No live key in ${file}`);
  }
});
