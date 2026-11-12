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
  meetingId: optionalId,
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
export const meetingInput = z.object({ teamId: id, title, notes: description, heldAt: instant });
export const decisionInput = z.object({ meetingId: id, title, rationale: description });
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
