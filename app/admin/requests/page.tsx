import { AdministrationNav } from "@/app/admin/access/administration-nav";
import { EmptyState, PageHeader, ScrollRegion } from "@/app/components/ui";
import { listPendingAccessRequests } from "@/lib/auth/access-request";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { notFound } from "next/navigation";
import { RequestActions } from "./request-actions";

export default async function AccessRequestsPage() {
  const principal = await requirePagePrincipal();
  if (!canManageMembers(principal)) notFound();
  const requests = await listPendingAccessRequests(principal.memberId);
  return (
    <main className="workspace-shell administration">
      <div className="workspace-content">
        <PageHeader
          title="Access requests"
          description="Review people who signed in with a wallet that has no member account."
        />
        <AdministrationNav view="requests" />
        <p className="admin-access-note">
          The wallet is proven by signature. The name, contact and message are what the applicant
          typed, so confirm who they are before approving.
        </p>
        {requests.length ? (
          <section className="data-panel" aria-label="Pending access requests">
            <ScrollRegion label="Pending access requests">
              <table className="data-table directory-table">
                <caption className="sr-only">Pending access requests</caption>
                <thead>
                  <tr>
                    <th scope="col">Applicant</th>
                    <th scope="col">Contact</th>
                    <th scope="col">Message</th>
                    <th scope="col">First requested</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((request) => (
                    <tr key={request.id}>
                      <th scope="row">
                        <strong>{request.displayName}</strong>
                        <small className="admin-identity">
                          <span title={request.address}>
                            {request.address.slice(0, 8)}…{request.address.slice(-6)}
                          </span>
                        </small>
                      </th>
                      <td data-label="Contact">{request.contact}</td>
                      <td data-label="Message">{request.message || "No message"}</td>
                      <td data-label="First requested">
                        <time dateTime={request.createdAt.toISOString()}>
                          {request.createdAt.toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                            timeZone: "UTC",
                          })}
                        </time>
                      </td>
                      <td data-label="Actions">
                        <RequestActions id={request.id} name={request.displayName} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </section>
        ) : (
          <EmptyState
            title="No pending requests"
            description="New requests appear here after someone signs in with an unknown wallet and asks for access."
            subject="member"
          />
        )}
      </div>
    </main>
  );
}
