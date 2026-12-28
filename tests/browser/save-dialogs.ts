/**
 * Runs the production build in headless Chrome and saves decisions and action items on board
 * meeting pages: straight after creating the meeting, and after a full page load.
 * Use: pnpm worktree build && pnpm worktree save-dialogs
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { SESSION_COOKIE_NAME } from "../../lib/auth/constants";
import {
  requireWorktreeDatabaseUrl,
  requireWorktreeProfile,
} from "../../lib/testing/worktree-profile";

const SAVES_PER_PATH = 32;
/** Enough to prove the defect; a broken build should not take minutes to fail. */
const STUCK_LIMIT = 5;
const profile = requireWorktreeProfile();
const url = requireWorktreeDatabaseUrl(profile, "demo", process.env.DATABASE_URL);
const origin = `http://localhost:${profile.appPort}`;
const chrome = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((path) => path && existsSync(path));
if (!chrome) throw new Error("Set CHROME_PATH to a Chrome or Chromium executable.");

const pool = new Pool({ connectionString: url });
const temporary = mkdtempSync(join(tmpdir(), "save-dialogs-"));
const children: ChildProcess[] = [];
const administrator = randomUUID();
const session = randomBytes(32).toString("hex");
const run = `Save check ${administrator.slice(0, 8)}`;
let failures = 0;
let count = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function check(label: string, actual: unknown, expected: unknown) {
  const passed = JSON.stringify(actual) === JSON.stringify(expected);
  if (!passed) failures += 1;
  console.log(
    `${passed ? "PASS" : "FAIL"}  ${label}${passed ? "" : `: ${JSON.stringify(actual)}`}`,
  );
}

type Message = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
};

/** The few Chrome DevTools Protocol calls this needs, so no browser framework is required. */
async function openBrowser(executable: string) {
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      "--no-first-run",
      "--window-size=1440,1400",
      `--user-data-dir=${temporary}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  children.push(child);
  const address = await new Promise<string>((resolve, reject) => {
    let text = "";
    child.stderr.on("data", (data) => {
      text += data;
      const port = text.match(/ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
      if (port) resolve(`http://127.0.0.1:${port}`);
    });
    child.once("exit", () => reject(new Error("Chrome did not start.")));
  });
  const targets = (await (await fetch(`${address}/json`)).json()) as {
    type: string;
    webSocketDebuggerUrl: string;
  }[];
  const target = targets.find((entry) => entry.type === "page");
  if (!target) throw new Error("Chrome opened no page.");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
  const waiting = new Map<number, (message: Message) => void>();
  const listeners = new Map<string, (params: Record<string, unknown>) => void>();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as Message;
    if (message.id) waiting.get(message.id)?.(message);
    else if (message.method) listeners.get(message.method)?.(message.params ?? {});
  });
  let next = 0;
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      next += 1;
      waiting.set(next, (message) =>
        message.error ? reject(new Error(message.error.message)) : resolve(message.result ?? {}),
      );
      socket.send(JSON.stringify({ id: next, method, params }));
    });
  return { send, on: listeners.set.bind(listeners) };
}

async function main(executable: string) {
  await pool.query("INSERT INTO person (id, kind) VALUES ($1, 'member')", [administrator]);
  await pool.query(
    "INSERT INTO member (person_id, display_name, org_permission) VALUES ($1, 'Save Check', 'administrator')",
    [administrator],
  );
  const { rows } = await pool.query(
    "INSERT INTO wallet_identity (member_id, address) VALUES ($1, $2) RETURNING id",
    [administrator, `0x${randomBytes(20).toString("hex")}`],
  );
  await pool.query(
    "INSERT INTO session (id, member_id, wallet_identity_id, created_at, expires_at, last_seen_at) VALUES ($1, $2, $3, now(), now() + interval '1 day', now())",
    [session, administrator, rows[0].id],
  );

  children.push(
    spawn(
      "node_modules/.bin/next",
      ["start", "--hostname", "127.0.0.1", "--port", String(profile.appPort)],
      { stdio: "ignore" },
    ),
  );
  const { send, on } = await openBrowser(executable);
  const evaluate = async (expression: string) => {
    const { result, exceptionDetails } = (await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as { result: { value: unknown }; exceptionDetails?: { text: string } };
    if (exceptionDetails) throw new Error(`${exceptionDetails.text}: ${expression}`);
    return result.value;
  };
  /** Polls a condition in the page. Navigation can interrupt a call, so errors count as "not yet". */
  const until = async (condition: string, limit = 10_000) => {
    for (const end = Date.now() + limit; Date.now() < end; await sleep(25))
      if (await evaluate(`!!(${condition})`).catch(() => false)) return true;
    return false;
  };
  const must = async (condition: string) => {
    if (!(await until(condition))) throw new Error(`Timed out waiting for: ${condition}`);
  };
  const helpers = `
    window.dialog = () => document.querySelector('[role=dialog]');
    window.button = (name) => [...document.querySelectorAll('button')].find((item) =>
      item.textContent.trim() === name && Object.keys(item).some((key) => key.startsWith('__reactProps')));
    window.fill = (name, value) => {
      const field = dialog().querySelector('[name=' + name + ']');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };`;
  await send("Page.enable");
  await send("Network.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: helpers });
  await send("Network.setCookie", {
    name: SESSION_COOKIE_NAME,
    value: session,
    url: origin,
    httpOnly: true,
  });
  const open = async (path: string, ready: string) => {
    await evaluate("window.leaving = true");
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (!(await send("Page.navigate", { url: `${origin}${path}` })).errorText) break;
      await sleep(250);
    }
    await must(`!window.leaving && window.button?.('${ready}')`);
  };

  const forms = {
    decision: { button: "Record decision", submit: "Record decision", rows: "workspace_decision" },
    "action item": {
      button: "New action item",
      submit: "Create action item",
      rows: "project_task",
    },
  } as const;
  type Kind = keyof typeof forms;
  const stored = async (kind: Kind, title: string) =>
    (
      await pool.query(`SELECT count(*)::int AS n FROM ${forms[kind].rows} WHERE title = $1`, [
        title,
      ])
    ).rows[0].n as number;
  const start = async (kind: Kind, title: string) => {
    await evaluate(`button('${forms[kind].button}').click()`);
    await must("dialog()");
    await evaluate(`fill('title', ${JSON.stringify(title)})`);
    if (kind === "decision") await evaluate("fill('rationale', 'Synthetic rationale')");
  };
  const submit = () => evaluate("dialog().querySelector('[type=submit]').click()");
  const listed = (title: string) =>
    until(
      `[...document.querySelectorAll('main strong')].some((item) => item.textContent.trim() === ${JSON.stringify(title)})`,
      3000,
    );
  const createMeeting = async () => {
    count += 1;
    await open("/meetings", "New board meeting");
    await evaluate("button('New board meeting').click()");
    await must("dialog()");
    await evaluate(`fill('title', '${run} meeting ${count}')`);
    await evaluate("fill('heldAt', '2030-01-02T18:00')");
    await submit();
    await must("location.pathname.length > 30 && button('Record decision') && !dialog()");
    return String(await evaluate("location.pathname"));
  };

  // Six saves for each meeting, alternating the forms, until each path has enough.
  for (const path of ["after creating the meeting", "after a full page load"] as const) {
    const result = { saves: 0, stuck: 0, unlisted: 0, notStoredOnce: 0 };
    let slowest = 0;
    while (result.saves < SAVES_PER_PATH && result.stuck < STUCK_LIMIT) {
      const meeting = await createMeeting();
      for (
        let save = 0;
        save < 6 && result.saves < SAVES_PER_PATH && result.stuck < STUCK_LIMIT;
        save += 1
      ) {
        if (path === "after a full page load") await open(meeting, "Record decision");
        const kind: Kind = result.saves % 2 ? "action item" : "decision";
        count += 1;
        const title = `${run} ${kind} ${count}`;
        await start(kind, title);
        const began = Date.now();
        await submit();
        result.saves += 1;
        if (await until("!dialog()", 3000)) {
          slowest = Math.max(slowest, Date.now() - began);
          if (!(await listed(title))) result.unlisted += 1;
        } else {
          result.stuck += 1;
          if (path === "after creating the meeting") save = 6;
        }
        if ((await stored(kind, title)) !== 1) result.notStoredOnce += 1;
      }
    }
    check(`${path}: every save closes its dialog, is listed and is stored once`, result, {
      saves: SAVES_PER_PATH,
      stuck: 0,
      unlisted: 0,
      notStoredOnce: 0,
    });
    console.log(`      slowest dialog: ${slowest} ms`);
  }

  // The next POST is answered by this instead of the server.
  let interrupt: "offline" | "bad gateway" | null = null;
  on("Fetch.requestPaused", ({ requestId, request }) => {
    const post = (request as { method: string }).method === "POST";
    const failure = post ? interrupt : null;
    if (failure) interrupt = null;
    const answer =
      failure === "offline"
        ? send("Fetch.failRequest", { requestId, errorReason: "ConnectionFailed" })
        : failure
          ? send("Fetch.fulfillRequest", { requestId, responseCode: 502 })
          : send("Fetch.continueRequest", { requestId });
    // The page may cancel a request, such as a prefetch, before it is answered.
    answer.catch(() => {});
  });

  const state = async () =>
    JSON.parse(
      String(
        await evaluate(`JSON.stringify({
          open: Boolean(dialog()),
          error: Boolean(dialog()?.querySelector('[role=alert]')?.textContent.trim()),
          ready: dialog()?.querySelector('[type=submit]')?.disabled === false,
          title: dialog()?.querySelector('[name=title]')?.value ?? null,
        })`),
      ),
    );
  const permission = (value: string) =>
    pool.query("UPDATE member SET org_permission = $1 WHERE person_id = $2", [
      value,
      administrator,
    ]);

  for (const kind of ["decision", "action item"] as const) {
    const problems: [string, string, () => unknown, () => unknown][] = [
      ["a validation failure", "   ", () => {}, () => {}],
      ["a refused save", "", () => permission("member"), () => permission("administrator")],
      [
        "a lost connection",
        "",
        () => {
          interrupt = "offline";
        },
        () => {},
      ],
      [
        "a gateway error",
        "",
        () => {
          interrupt = "bad gateway";
        },
        () => {},
      ],
    ];
    for (const [label, badTitle, before, after] of problems) {
      await createMeeting();
      await send("Fetch.enable");
      count += 1;
      const title = `${run} ${kind} ${count}`;
      await start(kind, badTitle || title);
      await before();
      await submit();
      await until("!dialog() || dialog().querySelector('[role=alert]')", 3000);
      await after();
      const seen = await state();
      check(`${kind}: ${label} shows an error, keeps the text and can be retried`, seen, {
        open: true,
        error: true,
        ready: true,
        title: badTitle || title,
      });
      if (seen.open) {
        await evaluate(`fill('title', ${JSON.stringify(title)})`);
        if (kind === "decision") await evaluate("fill('rationale', 'Synthetic rationale')");
        await submit();
        const closed = await until("!dialog()", 3000);
        check(
          `${kind}: retry after ${label} saves once`,
          [closed, await listed(title), await stored(kind, title)],
          [true, true, 1],
        );
      }
      await send("Fetch.disable");
    }

    // A slow connection leaves time to press again. These are real input events.
    await createMeeting();
    await send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 400,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    for (const method of ["clicks", "Enter"] as const) {
      count += 1;
      const title = `${run} ${kind} ${count}`;
      await start(kind, title);
      await evaluate(
        `dialog().querySelector('${method === "clicks" ? "[type=submit]" : "[name=title]"}').scrollIntoView({ block: 'center' })`,
      );
      await evaluate("dialog().querySelector('[name=title]').focus({ preventScroll: true })");
      const box = JSON.parse(
        String(
          await evaluate(
            "JSON.stringify((({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(dialog().querySelector('[type=submit]').getBoundingClientRect()))",
          ),
        ),
      );
      for (let press = 0; press < 5; press += 1)
        for (const type of method === "clicks"
          ? ["mousePressed", "mouseReleased"]
          : ["keyDown", "keyUp"])
          await (method === "clicks"
            ? send("Input.dispatchMouseEvent", {
                type,
                ...box,
                button: "left",
                clickCount: press + 1,
              })
            : send("Input.dispatchKeyEvent", {
                type,
                key: "Enter",
                code: "Enter",
                windowsVirtualKeyCode: 13,
                text: type === "keyDown" ? "\r" : undefined,
              }));
      check(
        `${kind}: five rapid ${method} save once`,
        [await until("!dialog()", 6000), await listed(title), await stored(kind, title)],
        [true, true, 1],
      );
      if (await evaluate("Boolean(dialog())")) await createMeeting();
    }
    await send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }
}

try {
  await main(chrome);
} catch (error) {
  failures += 1;
  console.log(`FAIL  ${error instanceof Error ? error.message : error}`);
} finally {
  for (const child of children) child.kill();
  await sleep(500);
  // Remove only what this run created.
  await pool.query("DELETE FROM activity WHERE actor_id = $1", [administrator]);
  await pool.query("DELETE FROM project_task WHERE title LIKE $1", [`${run}%`]);
  await pool.query("DELETE FROM workspace_decision WHERE title LIKE $1", [`${run}%`]);
  await pool.query("DELETE FROM workspace_meeting WHERE title LIKE $1", [`${run}%`]);
  await pool.query("DELETE FROM session WHERE member_id = $1", [administrator]);
  await pool.query("DELETE FROM wallet_identity WHERE member_id = $1", [administrator]);
  await pool.query("DELETE FROM member WHERE person_id = $1", [administrator]);
  await pool.query("DELETE FROM person WHERE id = $1", [administrator]);
  await pool.end();
  rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(failures ? `${failures} check(s) failed.` : "All save dialog checks passed.");
process.exit(failures ? 1 : 0);
