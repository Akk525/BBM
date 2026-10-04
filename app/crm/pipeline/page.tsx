import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { listCrmOwners, listPipeline } from "@/lib/crm/service";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

const STAGES = [
  "prospect",
  "contacted",
  "meeting",
  "pitching",
  "negotiating",
  "active",
  "dormant",
  "closed",
] as const;
const stageSchema = z.enum(STAGES);
const dueSchema = z.enum(["overdue", "next7"]);

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; owner?: string; due?: string }>;
}) {
  const principal = await requirePagePrincipal();
  if (!(await authorizeCrm(principal.memberId, "read"))) notFound();
  const raw = await searchParams;
  const stage = stageSchema.safeParse(raw.stage).data;
  const ownerId = z.string().uuid().safeParse(raw.owner).data;
  const due = dueSchema.safeParse(raw.due).data;
  const [items, owners] = await Promise.all([
    listPipeline(principal.memberId, { stage, ownerId, due }),
    listCrmOwners(principal.memberId),
  ]);
  const stages = stage ? [stage] : STAGES;

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="wordmark" href="/">
          BoilerBlockchain
        </Link>
        <nav aria-label="Workspace">
          <Link href="/crm">CRM</Link>
          <Link aria-current="page" href="/crm/pipeline">
            Pipeline
          </Link>
          <Link href="/settings">Settings</Link>
        </nav>
      </header>
      <div className="workspace-content">
        <Link className="back-link" href="/crm">
          ← Relationships
        </Link>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">Operations / Partnerships</p>
            <h1>Opportunity pipeline</h1>
            <p>Find the next conversation and keep follow-ups moving.</p>
          </div>
          <span className="record-count">{items.length} opportunities</span>
        </div>

        <form className="pipeline-filters" method="get" action="/crm/pipeline">
          <label>
            Stage
            <select name="stage" defaultValue={stage ?? ""}>
              <option value="">All stages</option>
              {STAGES.map((value) => (
                <option value={value} key={value}>
                  {value.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Owner
            <select name="owner" defaultValue={ownerId ?? ""}>
              <option value="">All owners</option>
              {owners.map((owner) => (
                <option value={owner.id} key={owner.id}>
                  {owner.displayName}
                </option>
              ))}
            </select>
          </label>
          <label>
            Follow-up
            <select name="due" defaultValue={due ?? ""}>
              <option value="">All dates</option>
              <option value="overdue">Overdue</option>
              <option value="next7">Next 7 days</option>
            </select>
          </label>
          <button type="submit">Apply filters</button>
        </form>

        {items.length === 0 ? (
          <section className="crm-panel">
            <p className="empty-copy">No opportunities match these filters.</p>
          </section>
        ) : (
          <div className="pipeline-stages">
            {stages.map((currentStage) => {
              const rows = items.filter((item) => item.stage === currentStage);
              if (rows.length === 0) return null;
              return (
                <section className="crm-panel pipeline-stage" key={currentStage}>
                  <div className="opportunity-heading">
                    <h2>{currentStage.replaceAll("_", " ")}</h2>
                    <span className="record-count">{rows.length}</span>
                  </div>
                  <ul className="record-list">
                    {rows.map((item) => (
                      <li key={item.id}>
                        <Link
                          className="record-row pipeline-row"
                          href={`/crm/opportunities/${item.id}`}
                        >
                          <span>
                            <strong>{item.title}</strong>
                            <small>
                              {item.organizationName} · {item.ownerName ?? "Unassigned"}
                            </small>
                          </span>
                          <span
                            className={
                              item.nextFollowUp &&
                              item.nextFollowUp < new Date().toISOString().slice(0, 10)
                                ? "followup-overdue"
                                : ""
                            }
                          >
                            {item.nextFollowUp ?? "No follow-up"}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
