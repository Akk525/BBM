import { z } from "zod";
const id = z.string().uuid();
const title = z.string().trim().min(1).max(160);
const description = z.string().trim().max(12000).default("");
const optionalId = z
  .string()
  .transform((v) => v || null)
  .pipe(id.nullable());
const date = z
  .string()
  .refine(
    (v) =>
      !v ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v) &&
        !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
        new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v),
    "Enter a valid date",
  )
  .transform((v) => v || null);
const instant = z
  .string()
  .datetime({ offset: true })
  .transform((v) => new Date(v));
export const teamInput = z.object({
  name: title,
  description,
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});
export const projectInput = z.object({
  name: title,
  description,
  teamId: optionalId,
  type: z.enum(["development", "research", "education", "operations"]),
  status: z.enum(["active", "paused", "completed"]),
  dueDate: date,
});
export const taskInput = z.object({
  teamId: id.optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
  projectId: optionalId.default(""),
  meetingId: optionalId.default(""),
  confirmAudience: z.literal("on").optional(),
  title,
  description,
  assigneeId: optionalId,
  status: z.enum(["todo", "in_progress", "in_review", "blocked", "done"]),
  priority: z.enum(["low", "medium", "high"]),
  dueDate: date,
});
export const eventInput = z
  .object({
    teamId: id,
    title,
    description,
    location: z.string().trim().max(500),
    startsAt: instant,
    endsAt: instant,
  })
  .refine((v) => v.endsAt >= v.startsAt, {
    path: ["endsAt"],
    message: "End must be at or after start",
  });
export const meetingInput = z.object({
  teamId: id,
  title,
  agenda: description,
  notes: description,
  heldAt: instant,
});
const optionalUrl = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => v || null)
  .refine((v) => v === null || /^https?:\/\/[^\s]+$/i.test(v), "Use an HTTP or HTTPS URL")
  .refine((v) => v === null || z.string().url().safeParse(v).success, "Use an HTTP or HTTPS URL");
export const boardMeetingInput = z.object({
  title,
  heldAt: instant,
  agenda: description,
  notes: description,
  status: z.enum(["scheduled", "held", "cancelled"]).default("scheduled"),
  minutesUrl: optionalUrl.default(""),
  minutesSectionUrl: optionalUrl.default(""),
});
export const decisionInput = z.object({
  meetingId: id,
  title,
  description,
  rationale: description,
  decidedOn: date.optional(),
  clearDecisionDate: z.literal("on").optional(),
  teamId: optionalId.default(""),
  projectId: optionalId.default(""),
  supersedesDecisionId: optionalId.default(""),
  teamChange: z.union([id, z.literal("clear"), z.literal("")]).default(""),
  projectChange: z.union([id, z.literal("clear"), z.literal("")]).default(""),
});
export const attendanceInput = z.object({
  meetingId: id,
  memberId: id,
  status: z.enum(["present", "remote", "excused", "absent", "remove"]),
});
export const meetingContextInput = z.object({
  meetingId: id,
  kind: z.enum(["team", "project"]),
  targetId: id,
  operation: z.enum(["add", "remove"]),
});
export const taskReviewInput = z.object({
  meetingId: id,
  taskId: id,
  operation: z.enum(["add", "remove"]),
});
export const publishTaskInput = z.object({
  taskId: id,
  expectedUpdatedAt: z.string().datetime(),
  projectId: optionalId,
  teamId: id,
  assigneeId: optionalId,
  title,
  description,
  confirm: z.literal("on", {
    errorMap: () => ({ message: "Confirm the fields that will become visible." }),
  }),
});
export const documentInput = z.object({
  teamId: id,
  title,
  description,
  url: z
    .string()
    .trim()
    .url()
    .max(2000)
    .refine((v) => /^https?:\/\//.test(v), "Use an HTTP or HTTPS URL"),
  kind: z.enum(["spec", "brief", "deck", "proposal", "guide", "other"]),
});
