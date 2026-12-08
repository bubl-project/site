import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The association files are plain JSON that every universal link and App Link
// of both apps depends on: a syntax error or a wrong path breaks them all.
const read = (name) => readFileSync(new URL(`../public/.well-known/${name}`, import.meta.url), "utf8");
const aasa = JSON.parse(read("apple-app-site-association"));
const assetlinks = JSON.parse(read("assetlinks.json"));

const CUSTOMER = "9QMX75V342.com.mas595.bubl";
const RUNNER = "9QMX75V342.com.mas595.bublrunner";

const pathsOf = (appID) => aasa.applinks.details.find((entry) => entry.appID === appID).paths;

/** Apple's legacy `paths` pattern: `*` any run of characters, `?` one, case-sensitive. */
const toRegExp = (pattern) =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);

/** Whether an app claims a path: the first pattern that matches decides, and `NOT ` excludes. */
function claims(appID, path) {
  for (const raw of pathsOf(appID)) {
    const excluded = raw.startsWith("NOT ");
    if (toRegExp(excluded ? raw.slice(4) : raw).test(path)) return !excluded;
  }
  return false;
}

const HASH = "ab".repeat(32);

test("the customer app claims every path but the runner's and Pagopar's return", () => {
  assert.deepEqual(pathsOf(CUSTOMER), ["NOT /runner/*", "NOT /pagopar/*", "*"]);
});

test("Pagopar's return stays in the browser: neither app claims it", () => {
  for (const path of [`/pagopar/${HASH}`, `/pagopar/${HASH}/`, "/pagopar/x"]) {
    assert.equal(claims(CUSTOMER, path), false, path);
    assert.equal(claims(RUNNER, path), false, path);
  }
});

test("the customer app still claims its own links", () => {
  for (const path of [
    "/",
    "/main/lavadero/lavadero-sol",
    "/main/activity/list",
    "/main/provider/4/12",
    "/auth",
    "/onboarding/terms",
    "/pagoparx",
    "/pago/x",
  ]) {
    assert.equal(claims(CUSTOMER, path), true, path);
  }
  for (const path of ["/runner/panel/vincular", "/runner/service-requests"]) {
    assert.equal(claims(CUSTOMER, path), false, path);
  }
});

test("the runner app's links and web credentials don't change", () => {
  assert.deepEqual(pathsOf(RUNNER), [
    "/runner/purchase/*",
    "/runner/service-requests",
    "/runner/register-provider",
    "/runner/onboarding/provider/*",
    "/runner/auth/change-password",
    "/runner/panel/*",
  ]);
  assert.equal(claims(RUNNER, "/runner/panel/vincular"), true);
  assert.deepEqual(aasa.applinks.apps, []);
  assert.deepEqual(aasa.applinks.details.map((entry) => entry.appID), [RUNNER, CUSTOMER]);
  assert.deepEqual(aasa.webcredentials, { apps: [RUNNER] });
});

test("assetlinks.json: both Android apps, handling their own links", () => {
  const packages = assetlinks.map((statement) => statement.target.package_name);
  assert.deepEqual(packages, ["com.mas595.bublrunner", "com.mas595.bubl"]);
  for (const statement of assetlinks) {
    assert.ok(statement.relation.includes("delegate_permission/common.handle_all_urls"), statement.target.package_name);
    assert.ok(statement.target.sha256_cert_fingerprints.length > 0, statement.target.package_name);
  }
});
