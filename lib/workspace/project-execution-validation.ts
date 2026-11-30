import { milestoneStatus, outcomeCategory } from "@/db/schema";
import { z } from "zod";

const uuid = z.string().uuid();
const date = z.string().date();
const optionalDate = date
  .or(z.literal(""))
  .optional()
  .transform((value) => value || null);
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = z
  .string()
  .trim()
  .max(4000)
  .optional()
  .transform((value) => value || null);
const evidenceUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .regex(/^https?:\/\/[^\s]+$/)
  .or(z.literal(""))
  .optional()
  .transform((value) => value || null);

const project = z.object({ projectId: uuid });
const existing = project.extend({ id: uuid });
const versioned = existing.extend({ expectedUpdatedAt: z.string().datetime() });
const milestone = {
  title: requiredText(160),
  description: optionalText,
  targetDate: optionalDate,
};
const update = {
  summary: requiredText(4000),
  blockers: optionalText,
  nextSteps: optionalText,
  periodStart: optionalDate,
  periodEnd: optionalDate,
};
const outcome = {
  category: z.enum(outcomeCategory.enumValues),
  description: requiredText(4000),
  outcomeDate: date,
  evidenceUrl,
};

export const projectExecutionCommand = z
  .discriminatedUnion("operation", [
    project.extend({ operation: z.literal("create_milestone"), ...milestone }),
    versioned.extend({
      operation: z.literal("edit_milestone"),
      ...milestone,
      status: z.enum(milestoneStatus.enumValues),
    }),
    versioned.extend({
      operation: z.literal("move_milestone"),
      direction: z.enum(["up", "down"]),
    }),
    versioned.extend({ operation: z.literal("archive_milestone") }),
    existing.extend({ operation: z.literal("link_task"), taskId: uuid }),
    existing.extend({ operation: z.literal("unlink_task"), taskId: uuid }),
    project.extend({ operation: z.literal("publish_update"), ...update }),
    versioned.extend({ operation: z.literal("edit_update"), ...update }),
    project.extend({ operation: z.literal("record_outcome"), ...outcome }),
    versioned.extend({ operation: z.literal("edit_outcome"), ...outcome }),
  ])
  .superRefine((input, ctx) => {
    if (input.operation !== "publish_update" && input.operation !== "edit_update") return;
    if (
      Boolean(input.periodStart) !== Boolean(input.periodEnd) ||
      (input.periodStart && input.periodEnd && input.periodStart > input.periodEnd)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Enter both reporting dates, with the start on or before the end.",
        path: ["periodEnd"],
      });
    }
  });

export type ProjectExecutionCommand = z.input<typeof projectExecutionCommand>;
