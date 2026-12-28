/** Stage and type names shared by CRM forms, filters and tables. Stages are in working order. */
export const DEAL_STAGES = [
  "prospect",
  "contacted",
  "meeting",
  "pitching",
  "negotiating",
  "active",
  "dormant",
  "closed",
] as const;
export const INACTIVE_STAGES: readonly string[] = ["dormant", "closed"];
export const DEAL_KINDS = [
  "sponsorship",
  "collaboration",
  "workshop",
  "grant",
  "technical_partnership",
  "event",
] as const;
