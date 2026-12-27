import { Pool } from "pg";
import { requireStage2Checkout } from "../lib/testing/worktree-profile";

requireStage2Checkout();

// This script has no configurable database target. It only adds synthetic records
// to the same marked, loopback-only demo database used by the Stage 2 runner.
const connectionString =
  "postgresql://bum_stage2_demo:synthetic-demo-only@127.0.0.1:55483/bum_stage2_demo";
const markerPool = new Pool({ connectionString });
try {
  const marker = await markerPool.query(
    "SELECT purpose FROM bum_demo_safety.marker WHERE purpose = $1",
    ["BUM synthetic Stage 2 demo only"],
  );
  if (marker.rowCount !== 1) throw new Error("Synthetic demo database marker missing.");
  Object.assign(process.env, {
    DATABASE_URL: connectionString,
    APP_ORIGIN: "http://localhost:3000",
    AUTH_STATE_SECRET: "synthetic-ui-fixtures-only-not-for-production-0000",
    MAINNET_RPC_URL: "https://rpc.example.invalid",
    NODE_ENV: "development",
  });
  const {
    listOrganizations,
    getOrganizationDetail,
    createOrganization,
    createOpportunity,
    createContact,
    updateOpportunityStage,
  } = await import("../lib/crm/service");
  const actor = "34800000-0000-4000-8000-000000000001";
  const existing = [...(await listOrganizations(actor)), ...(await listOrganizations(actor, true))];
  const fixtures = [
    {
      name: "Demo Campus Research Lab",
      description: "University research collaboration and technical workshops.",
      domain: "campus-research.example",
      title: "Research workshop collaboration",
      offset: -3,
      stage: "contacted" as const,
    },
    {
      name: "Demo Builder Network",
      description: "Developer education and student builder support.",
      domain: "builder-network.example",
      title: "Developer program sponsorship",
      offset: -1,
      stage: "pitching" as const,
    },
    {
      name: "Demo Open Source Guild",
      description: "Open source mentorship and engineering partnerships.",
      domain: "open-source-guild.example",
      title: "Mentorship partnership",
      offset: 2,
      stage: "active" as const,
    },
    {
      name: "Demo Distributed Systems Studio",
      description: "Technical talks, protocol research and student opportunities.",
      domain: "distributed-studio.example",
      title: "Protocol engineering speaker series",
      offset: 5,
      stage: "meeting" as const,
    },
    {
      name: "Demo Community Fund",
      description: "Community grants and education funding.",
      domain: "community-fund.example",
      title: "Education grant proposal",
      offset: 9,
      stage: "prospect" as const,
    },
  ];
  for (const fixture of fixtures) {
    const current = existing.find((record) => record.name === fixture.name);
    if (current?.archivedAt) continue;
    const id =
      current?.id ??
      (await createOrganization(actor, {
        name: fixture.name,
        description: fixture.description,
        website: `https://${fixture.domain}`,
      }));
    const detail = await getOrganizationDetail(actor, id);
    if (!detail.opportunities.some((item) => item.title === fixture.title)) {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() + fixture.offset);
      const opportunityId = await createOpportunity(actor, id, {
        title: fixture.title,
        description: "Synthetic relationship opportunity for local UI verification.",
        notes: "Demo data only; manually maintained through the normal service.",
        kind: "collaboration",
        nextFollowUp: date.toISOString().slice(0, 10),
      });
      await updateOpportunityStage(actor, opportunityId, fixture.stage);
    }
    if (!detail.contacts.some((contact) => contact.displayName === "Demo liaison")) {
      await createContact(actor, id, {
        displayName: "Demo liaison",
        email: `liaison@${fixture.domain}`,
        title: "Community partnerships",
        notes: "Synthetic contact; no messages are sent.",
      });
    }
  }
  console.log(
    "Added synthetic relationship fixtures through existing authorized services. Existing records and edits were retained.",
  );
} finally {
  await markerPool.end();
}
process.exit(0);
