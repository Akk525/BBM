/**
 * Runs the production build behind a local HTTPS reverse proxy and signs in with throwaway keys.
 * Synthetic signed messages only: this does not replace the real-wallet browser checklist.
 * Use: pnpm worktree build && pnpm worktree hosted-auth
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import {
  requireWorktreeDatabaseUrl,
  requireWorktreeProfile,
} from "../lib/testing/worktree-profile";

const HOST = "workspace.example.test";
const ORIGIN = `https://${HOST}`;
const EVIL = "https://evil.example.test";
const url = requireWorktreeDatabaseUrl(requireWorktreeProfile(), "demo", process.env.DATABASE_URL);
const pool = new Pool({ connectionString: url });
const temporary = mkdtempSync(join(tmpdir(), "hosted-auth-"));
const servers: ChildProcess[] = [];
const people: string[] = [];
const nonces: string[] = [];
const addresses: string[] = [];
let failures = 0;
let client = 0;

function check(label: string, actual: unknown, expected: unknown) {
  const passed = JSON.stringify(actual) === JSON.stringify(expected);
  if (!passed) failures += 1;
  console.log(
    `${passed ? "PASS" : "FAIL"}  ${label}${passed ? "" : `: ${JSON.stringify(actual)}`}`,
  );
}

async function freePort(): Promise<number> {
  const probe = http.createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => probe.once("listening", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

function startServer(port: number, origin: string | undefined) {
  const environment: NodeJS.ProcessEnv = { ...process.env, APP_ORIGIN: origin };
  if (origin === undefined) environment.APP_ORIGIN = undefined;
  const child = spawn(
    "node_modules/.bin/next",
    ["start", "--hostname", "127.0.0.1", "--port", String(port)],
    { env: environment, stdio: ["ignore", "pipe", "pipe"] },
  );
  servers.push(child);
  const output = { text: "" };
  child.stdout?.on("data", (data) => {
    output.text += data;
  });
  child.stderr?.on("data", (data) => {
    output.text += data;
  });
  return { child, output };
}

/** Whether a server started with this configuration ever answers a request successfully. */
async function serves(port: number, child: ChildProcess): Promise<boolean> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (child.exitCode !== null) return false;
    try {
      return (await fetch(`http://127.0.0.1:${port}/login`)).status < 500;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return false;
}

type Reply = { status: number; headers: http.IncomingHttpHeaders; text: string };

async function main() {
  const [key, certificate] = [join(temporary, "key.pem"), join(temporary, "cert.pem")];
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", `/CN=${HOST}`].concat([
      "-addext",
      `subjectAltName=DNS:${HOST}`,
      "-keyout",
      key,
      "-out",
      certificate,
    ]),
    { stdio: "ignore" },
  );

  const port = await freePort();
  const { child } = startServer(port, ORIGIN);
  if (!(await serves(port, child))) throw new Error("The production server did not start.");

  // "preserve" forwards the public Host, as Railway does. "rewrite" sends the internal address and
  // no forwarding headers, as a minimal proxy might.
  let mode: "preserve" | "rewrite" = "preserve";
  const proxy = https.createServer(
    { key: readFileSync(key), cert: readFileSync(certificate) },
    (incoming, outgoing) => {
      const { "x-test-client": client, ...headers } = incoming.headers;
      // The edge names the real client itself and discards whatever the visitor sent.
      headers["x-real-ip"] = String(client);
      if (mode === "preserve") {
        headers["x-forwarded-proto"] ??= "https";
        headers["x-forwarded-host"] ??= incoming.headers.host;
      } else {
        headers.host = `127.0.0.1:${port}`;
      }
      const upstream = http.request(
        { host: "127.0.0.1", port, method: incoming.method, path: incoming.url, headers },
        (response) => {
          outgoing.writeHead(response.statusCode ?? 502, response.headers);
          response.pipe(outgoing);
        },
      );
      upstream.on("error", () => outgoing.writeHead(502).end());
      incoming.pipe(upstream);
    },
  );
  proxy.listen(0, "127.0.0.1");
  await new Promise((resolve) => proxy.once("listening", resolve));
  const { port: proxyPort } = proxy.address() as AddressInfo;

  const call = (
    method: string,
    path: string,
    options: { headers?: Record<string, string>; body?: string } = {},
  ) =>
    new Promise<Reply>((resolve, reject) => {
      const request = https.request(
        {
          host: "127.0.0.1",
          port: proxyPort,
          servername: HOST,
          ca: readFileSync(certificate),
          method,
          path,
          // A different synthetic client address each time keeps the per-address limit out of the way.
          headers: { host: HOST, "x-test-client": `198.51.100.${++client}`, ...options.headers },
        },
        (response) => {
          let text = "";
          response.on("data", (data) => {
            text += data;
          });
          response.on("end", () =>
            resolve({ status: response.statusCode ?? 0, headers: response.headers, text }),
          );
        },
      );
      request.on("error", reject);
      request.end(options.body);
    });

  const newWallet = () => {
    const wallet = privateKeyToAccount(generatePrivateKey());
    addresses.push(wallet.address.toLowerCase());
    return wallet;
  };
  const addMember = async (address: string, archived = false) => {
    const id = randomUUID();
    people.push(id);
    await pool.query("INSERT INTO person (id, kind) VALUES ($1, 'member')", [id]);
    await pool.query(
      "INSERT INTO member (person_id, display_name, org_permission, archived_at) VALUES ($1, 'Hosted Check', 'member', $2)",
      [id, archived ? new Date() : null],
    );
    await pool.query("INSERT INTO wallet_identity (member_id, address) VALUES ($1, $2)", [
      id,
      address.toLowerCase(),
    ]);
  };
  const sign = async (
    wallet: ReturnType<typeof newWallet>,
    fields: { domain?: string; uri?: string } = {},
  ) => {
    const { nonce } = JSON.parse((await call("GET", "/api/auth/nonce")).text) as { nonce: string };
    nonces.push(nonce);
    const issuedAt = new Date();
    const message = createSiweMessage({
      address: wallet.address,
      chainId: 1,
      domain: HOST,
      uri: ORIGIN,
      version: "1",
      nonce,
      issuedAt,
      expirationTime: new Date(issuedAt.getTime() + 600_000),
      ...fields,
    });
    return JSON.stringify({ message, signature: await wallet.signMessage({ message }) });
  };
  const verify = (body: string, headers: Record<string, string> = {}) =>
    call("POST", "/api/auth/verify", {
      headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
      body,
    });
  const result = (reply: Reply) => [reply.status, reply.text ? JSON.parse(reply.text).code : null];
  const cookie = (reply: Reply) => reply.headers["set-cookie"]?.[0] ?? "";

  try {
    const signedOut = await call("GET", "/projects");
    check(
      "signed-out redirect stays on the public origin",
      new URL(signedOut.headers.location ?? "", ORIGIN).origin,
      ORIGIN,
    );
    check(
      "development sign-in is absent",
      (await call("POST", "/api/auth/dev-login", { headers: { origin: ORIGIN } })).status,
      404,
    );

    for (const [path, status] of [
      ["/api/health", "ok"],
      ["/api/ready", "ready"],
    ] as const) {
      const reply = await call("GET", path);
      check(
        `${path} without a session`,
        [reply.status, reply.text],
        [200, `{"status":"${status}"}`],
      );
    }

    const page = await call("GET", "/login");
    const policy = String(page.headers["content-security-policy"]);
    const nonce = policy.match(/'nonce-([^']+)'/)?.[1] ?? "none";
    const scripts = page.text.match(/<script\b[^>]*>/g) ?? [];
    check(
      "every script carries this response's nonce, except the hashed theme script",
      [
        scripts.length > 3,
        scripts.filter((tag) => !tag.includes(`nonce="${nonce}"`)).map((tag) => tag.slice(0, 28)),
      ],
      [true, ['<script id="workspace-theme"']],
    );
    check(
      "policy is enforced, not report-only",
      [
        policy.includes("frame-ancestors 'none'"),
        "content-security-policy-report-only" in page.headers,
      ],
      [true, false],
    );
    check(
      "HTTPS, sniffing, framing and referrer headers",
      [
        page.headers["strict-transport-security"],
        page.headers["x-content-type-options"],
        page.headers["x-frame-options"],
        page.headers["referrer-policy"],
        page.headers["x-powered-by"],
      ],
      ["max-age=31536000", "nosniff", "DENY", "same-origin", undefined],
    );

    const nonceStatuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const reply = await call("GET", "/api/auth/nonce", {
        headers: {
          "x-test-client": "198.51.100.250",
          "x-real-ip": `192.0.2.${attempt}`,
          "x-forwarded-for": `192.0.2.${attempt}`,
        },
      });
      nonceStatuses.push(reply.status);
      if (reply.status === 200) nonces.push(JSON.parse(reply.text).nonce);
    }
    check(
      "spoofed client addresses share one limit",
      [nonceStatuses.at(0), nonceStatuses.at(-1)],
      [200, 429],
    );
    const { rows } = await pool.query(
      "SELECT DISTINCT issued_to_ip FROM auth_nonce WHERE nonce = ANY($1)",
      [nonces],
    );
    check("the stored address is the proxy's", rows, [{ issued_to_ip: "198.51.100.250" }]);

    const member = newWallet();
    await addMember(member.address);
    const body = await sign(member);
    const signedIn = await verify(body);
    check("valid sign-in", signedIn.status, 204);
    check(
      "session cookie is Secure, HttpOnly and SameSite=Lax",
      [/; Secure/i, /; HttpOnly/i, /; SameSite=lax/i].every((part) => part.test(cookie(signedIn))),
      true,
    );
    const session = cookie(signedIn).split(";")[0] ?? "";
    check(
      "session opens Home",
      (await call("GET", "/", { headers: { cookie: session } })).status,
      200,
    );
    check("replayed message", result(await verify(body)), [401, "nonce_consumed"]);

    const mismatches: [string, { domain?: string; uri?: string }][] = [
      ["domain", { domain: "evil.example.test" }],
      ["scheme", { uri: `http://${HOST}` }],
      ["port", { domain: `${HOST}:8443`, uri: `${ORIGIN}:8443` }],
      ["internal address", { domain: `localhost:${port}`, uri: `http://localhost:${port}` }],
    ];
    for (const [label, fields] of mismatches)
      check(`signed ${label} mismatch`, result(await verify(await sign(newWallet(), fields))), [
        401,
        "domain_mismatch",
      ]);

    const forged = {
      "x-forwarded-host": "evil.example.test",
      "x-forwarded-proto": "https",
      forwarded: "host=evil.example.test;proto=https",
    };
    const evil = { domain: "evil.example.test", uri: EVIL };
    check(
      "forged forwarding headers cannot approve a foreign message",
      result(await verify(await sign(newWallet(), evil), forged)),
      [401, "domain_mismatch"],
    );
    check(
      "foreign Origin with matching Host and forwarding headers",
      result(
        await verify(await sign(newWallet(), evil), {
          ...forged,
          host: "evil.example.test",
          origin: EVIL,
        }),
      ),
      [403, "origin_mismatch"],
    );
    check(
      "logout from a foreign origin",
      result(
        await call("POST", "/api/auth/logout", {
          headers: { ...forged, host: "evil.example.test", origin: EVIL, cookie: session },
        }),
      ),
      [403, "origin_mismatch"],
    );
    check(
      "forged headers do not break a valid sign-in",
      (await verify(await sign(member), forged)).status,
      204,
    );

    const archived = newWallet();
    await addMember(archived.address, true);
    check("archived account", result(await verify(await sign(archived))), [403, "access_removed"]);

    const unknown = await verify(await sign(newWallet()));
    check("unknown wallet", JSON.parse(unknown.text), { status: "no_member" });
    const requested = await call("POST", "/api/auth/access-request", {
      headers: {
        origin: ORIGIN,
        cookie: cookie(unknown).split(";")[0] ?? "",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "displayName=Hosted+Check&contact=synthetic&message=",
    });
    check(
      "access request redirect",
      requested.headers.location,
      `${ORIGIN}/access-request?submitted=1`,
    );

    mode = "rewrite";
    check("proxy that hides the public host", (await verify(await sign(member))).status, 204);
    mode = "preserve";

    await call("POST", "/api/auth/logout", { headers: { origin: ORIGIN, cookie: session } });
    check(
      "signed-out session no longer opens Home",
      (await call("GET", "/", { headers: { cookie: session } })).status !== 200,
      true,
    );

    const invalid: [string, string | undefined][] = [
      ["missing", undefined],
      ["hosted HTTP", `http://${HOST}`],
      ["malformed", HOST],
    ];
    await Promise.all(
      invalid.map(async ([label, origin]) => {
        const otherPort = await freePort();
        const server = startServer(otherPort, origin);
        check(`${label} APP_ORIGIN never serves`, await serves(otherPort, server.child), false);
        check(
          `${label} APP_ORIGIN is named in the log`,
          server.output.text.includes("APP_ORIGIN"),
          true,
        );
      }),
    );
  } finally {
    proxy.closeAllConnections();
    proxy.close();
  }
}

try {
  await main();
} finally {
  for (const server of servers) server.kill();
  // Remove only what this run created.
  await pool.query("DELETE FROM session WHERE member_id = ANY($1)", [people]);
  await pool.query("DELETE FROM wallet_identity WHERE member_id = ANY($1)", [people]);
  await pool.query("DELETE FROM member WHERE person_id = ANY($1)", [people]);
  await pool.query("DELETE FROM person WHERE id = ANY($1)", [people]);
  await pool.query("DELETE FROM access_request WHERE address = ANY($1)", [addresses]);
  await pool.query("DELETE FROM auth_nonce WHERE nonce = ANY($1)", [nonces]);
  await pool.query(
    "DELETE FROM rate_limit_window WHERE subject = ANY($1) OR subject LIKE '198.51.100.%'",
    [addresses],
  );
  await pool.end();
  rmSync(temporary, { recursive: true, force: true });
}
console.log(failures ? `${failures} check(s) failed.` : "All hosted sign-in checks passed.");
process.exit(failures ? 1 : 0);
