/**
 * Refuses a deployment whose database role is wrong. Reads catalogs only and changes nothing.
 * Run it where the application runs, so it checks the role the application really uses:
 *
 *   pnpm exec tsx scripts/deployment-preflight.ts
 *
 * Exit code 0 means approved. Anything else means do not open the environment to anyone.
 * See docs/planning/deployment-readiness.md. The application never imports this file.
 */
import { Client } from "pg";

type Check = { problem: string; sql: string; stopHere?: boolean };

/** Each query returns one row, `bad`, true when the environment must be refused. */
const checks: Check[] = [
  {
    problem: "PostgreSQL is not version 16.",
    sql: "select current_setting('server_version_num')::int / 10000 <> 16 as bad",
  },
  {
    problem: "The btree_gist extension is not installed.",
    sql: "select not exists (select 1 from pg_extension where extname = 'btree_gist') as bad",
  },
  {
    problem: "This role is a superuser, or can create roles or databases, or bypass row security.",
    sql: `select rolsuper or rolcreaterole or rolcreatedb or rolbypassrls as bad
          from pg_roles where rolname = current_user`,
  },
  {
    problem: "This role belongs to another role, so it may gain that role's rights.",
    sql: `select exists (select 1 from pg_auth_members m join pg_roles r on r.oid = m.member
                         where r.rolname = current_user) as bad`,
  },
  {
    problem: "This role owns the database, a schema or a table, or can create tables.",
    sql: `select exists (select 1 from pg_class c join pg_roles r on r.oid = c.relowner
                         where r.rolname = current_user)
              or exists (select 1 from pg_namespace n join pg_roles r on r.oid = n.nspowner
                         where r.rolname = current_user)
              or exists (select 1 from pg_database d join pg_roles r on r.oid = d.datdba
                         where r.rolname = current_user and d.datname = current_database())
              or has_schema_privilege('public', 'CREATE')
              or has_database_privilege(current_database(), 'CREATE') as bad`,
  },
  {
    problem: "The application's tables are missing. Run the migrations first.",
    stopHere: true, // The later checks would only repeat this.
    sql: "select to_regclass('public.activity') is null or to_regclass('public.member') is null as bad",
  },
  {
    problem: "This role cannot read and add audit entries.",
    sql: `select not (has_table_privilege(to_regclass('public.activity'), 'SELECT')
                  and has_table_privilege(to_regclass('public.activity'), 'INSERT')) as bad`,
  },
  {
    problem:
      "This role can change or delete audit entries. As workspace_migrator, run: REVOKE UPDATE, DELETE ON TABLE activity FROM workspace_app;",
    sql: `select has_table_privilege(to_regclass('public.activity'), 'UPDATE, DELETE, TRUNCATE')
              or has_any_column_privilege(to_regclass('public.activity'), 'UPDATE') as bad`,
  },
  {
    problem: "This role is missing ordinary read or write access to an application table.",
    sql: `select exists (select 1 from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'activity'
              and not (has_table_privilege(c.oid, 'SELECT') and has_table_privilege(c.oid, 'INSERT')
                   and has_table_privilege(c.oid, 'UPDATE') and has_table_privilege(c.oid, 'DELETE'))) as bad`,
  },
];

async function main(): Promise<string[]> {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
  });
  client.on("error", () => {});
  await client.connect();
  const problems: string[] = [];
  for (const { problem, sql, stopHere } of checks) {
    const { rows } = await client.query<{ bad: boolean | null }>(sql);
    // Anything but a clear "false" is refused, including no answer.
    if (rows[0]?.bad === false) continue;
    problems.push(problem);
    if (stopHere) break;
  }
  await client.end();
  return problems;
}

if (!process.env.DATABASE_URL) {
  console.error("REFUSED: DATABASE_URL is not set.");
  process.exit(1);
}
main().then(
  (problems) => {
    for (const problem of problems) console.error(`REFUSED: ${problem}`);
    if (problems.length === 0)
      console.log(`APPROVED: all ${checks.length} database checks passed.`);
    process.exit(problems.length === 0 ? 0 : 1);
  },
  () => {
    // Database errors can contain connection details.
    console.error("REFUSED: the checks could not finish. Check the database connection.");
    process.exit(1);
  },
);
