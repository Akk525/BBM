/** A user-safe domain rule violation. Its message contains no hidden record data. */
export class ProgressionRuleError extends Error {}

/** A filter or parameter the viewer is not permitted to use; rejected, never silently ignored. */
export class ProgressionFilterError extends Error {
  constructor() {
    super("That filter is not available.");
  }
}
