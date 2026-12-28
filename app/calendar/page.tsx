import { PageHeader, ScrollRegion } from "@/app/components/ui";
import { EventForm } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { listReadableTasks } from "@/lib/tasks/service";
import { date as dateLabel, timestamp } from "@/lib/workspace/presentation";
import { taskHref } from "@/lib/workspace/presentation";
import { listEvents, listMeetings, listWritableTeams } from "@/lib/workspace/service";
import { ChevronLeftIcon, ChevronRightIcon } from "@radix-ui/react-icons";
import Link from "next/link";
const dayMs = 86400000;
const clock = (value: Date) =>
  value.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
export default async function CalendarPage({
  searchParams,
}: { searchParams: Promise<{ date?: string; view?: string; day?: string }> }) {
  const p = await requirePagePrincipal();
  const query = await searchParams;
  const today = new Date();
  const parsed =
    query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date)
      ? new Date(`${query.date}T00:00:00Z`)
      : today;
  const selected =
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() < 1900 ||
    parsed.getUTCFullYear() > 2100
      ? today
      : parsed;
  const view = query.view === "week" || query.view === "agenda" ? query.view : "month";
  const [events, meetings, tasks, teams] = await Promise.all([
    listEvents(p.memberId),
    listMeetings(p.memberId),
    listReadableTasks(p.memberId),
    listWritableTeams(p.memberId),
  ]);
  const items = [
    ...events.map(({ record }) => ({
      id: record.id,
      title: record.title,
      start: record.startsAt,
      end: record.endsAt,
      href: `/calendar/${record.id}`,
      kind: "Event",
    })),
    ...meetings.map(({ record }) => ({
      id: record.id,
      title: record.title,
      start: record.heldAt,
      end: record.heldAt,
      href: `/meetings/${record.id}`,
      kind: "Meeting",
    })),
    ...tasks
      .filter((task) => task.dueDate && task.status !== "done")
      .map((task) => ({
        id: task.id,
        title: task.title,
        start: new Date(`${task.dueDate}T00:00:00Z`),
        end: new Date(`${task.dueDate}T00:00:00Z`),
        href: taskHref(task),
        kind: "Task due",
      })),
  ].sort((a, b) => a.start.getTime() - b.start.getTime());
  const first = new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth(), 1));
  const start =
    view === "week"
      ? new Date(
          Date.UTC(
            selected.getUTCFullYear(),
            selected.getUTCMonth(),
            selected.getUTCDate() - selected.getUTCDay(),
          ),
        )
      : new Date(first.getTime() - first.getUTCDay() * dayMs);
  const daysInMonth = new Date(
    Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const count = view === "week" ? 7 : Math.ceil((first.getUTCDay() + daysInMonth) / 7) * 7;
  const days = Array.from({ length: count }, (_, i) => new Date(start.getTime() + i * dayMs));
  const nav = (offset: number) =>
    view === "week"
      ? new Date(selected.getTime() + offset * 7 * dayMs)
      : new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth() + offset, 1));
  const href = (date: Date, mode = view) =>
    `/calendar?date=${date.toISOString().slice(0, 10)}&view=${mode}`;
  const onDay = (date: Date) =>
    items.filter(
      (item) =>
        item.start.getTime() < date.getTime() + dayMs &&
        (item.end > date || (item.start.getTime() === item.end.getTime() && item.start >= date)),
    );
  const monthItems = items.filter(
    (item) =>
      item.start.getUTCFullYear() === selected.getUTCFullYear() &&
      item.start.getUTCMonth() === selected.getUTCMonth(),
  );
  const agendaItems =
    query.day === "1" ? onDay(new Date(selected.toISOString().slice(0, 10))) : monthItems;
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Calendar"
          description="Organization events, meetings and key deadlines. Times in UTC."
          action={teams.length ? <EventForm teams={teams} /> : undefined}
        />
        <div className="calendar-toolbar">
          <h2>
            {selected.toLocaleDateString("en-US", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })}
          </h2>
          <Link className="button button-secondary" href={href(today)}>
            Today
          </Link>
          <div className="calendar-arrows">
            <Link className="icon-button" href={href(nav(-1))} aria-label="Previous period">
              <ChevronLeftIcon />
            </Link>
            <Link className="icon-button" href={href(nav(1))} aria-label="Next period">
              <ChevronRightIcon />
            </Link>
          </div>
          <nav className="segmented" aria-label="Calendar view">
            {["month", "week", "agenda"].map((mode) => (
              <Link
                key={mode}
                href={href(selected, mode)}
                aria-current={view === mode ? "page" : undefined}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </Link>
            ))}
          </nav>
        </div>
        <div className="calendar-layout">
          <section aria-label={`${view} calendar`} className="data-panel calendar-panel">
            {view === "agenda" ? (
              <ul className="calendar-agenda">
                {agendaItems.length ? (
                  agendaItems.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} data-kind={item.kind}>
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.kind}</small>
                        </span>
                        <time dateTime={item.start.toISOString()}>
                          {item.kind === "Task due"
                            ? `Due ${dateLabel(item.start)}`
                            : timestamp(item.start)}
                        </time>
                      </Link>
                    </li>
                  ))
                ) : (
                  <li className="relationship-empty">No scheduled records this month.</li>
                )}
              </ul>
            ) : (
              <ScrollRegion label="Calendar dates. Choose a day for its agenda.">
                <div className={`calendar-grid ${view === "week" ? "calendar-week" : ""}`}>
                  <div className="calendar-weekdays">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                      <span key={day}>{day}</span>
                    ))}
                  </div>
                  <div className="calendar-days">
                    {days.map((date) => {
                      const key = date.toISOString().slice(0, 10);
                      return (
                        <div
                          key={key}
                          className={`calendar-day ${date.getTime() + dayMs <= today.getTime() ? "is-past" : ""} ${date.getUTCMonth() !== selected.getUTCMonth() ? "outside-month" : ""} ${key === today.toISOString().slice(0, 10) ? "is-today" : ""}`}
                        >
                          <Link
                            className="calendar-day-number"
                            href={`${href(date, "agenda")}&day=1`}
                            aria-label={`Agenda for ${key}`}
                          >
                            <span className="calendar-day-name" aria-hidden="true">
                              {date.toLocaleDateString("en-US", {
                                weekday: "short",
                                timeZone: "UTC",
                              })}
                            </span>
                            {date.getUTCDate()}
                          </Link>
                          <ul>
                            {onDay(date).map((item) => (
                              <li key={item.id}>
                                <Link
                                  className="calendar-item"
                                  data-kind={item.kind}
                                  title={`${item.title} · ${item.kind}`}
                                  href={item.href}
                                >
                                  <span>{item.title}</span>
                                  {item.kind === "Task due" || item.start < date ? null : (
                                    <small>{clock(item.start)}</small>
                                  )}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </ScrollRegion>
            )}
          </section>
          <aside className="relationship-section calendar-upcoming">
            <div className="relationship-section-heading">
              <h2>Upcoming</h2>
            </div>
            <ul className="calendar-agenda">
              {items
                .filter((item) => item.start >= new Date(today.toISOString().slice(0, 10)))
                .slice(0, 5)
                .map((item) => (
                  <li key={item.id}>
                    <Link href={item.href} data-kind={item.kind}>
                      <span className="calendar-date" aria-hidden="true">
                        <b>{item.start.getUTCDate()}</b>
                        {item.start.toLocaleDateString("en-US", {
                          month: "short",
                          timeZone: "UTC",
                        })}
                      </span>
                      <span>
                        <strong>{item.title}</strong>
                        <small>
                          {item.kind}
                          {item.kind === "Task due" ? "" : `, ${clock(item.start)}`}
                          <span className="sr-only"> on {dateLabel(item.start)}</span>
                        </small>
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
            {!items.some((item) => item.start >= new Date(today.toISOString().slice(0, 10))) ? (
              <p className="relationship-empty">No upcoming records scheduled.</p>
            ) : null}
          </aside>
        </div>
      </div>
    </main>
  );
}
