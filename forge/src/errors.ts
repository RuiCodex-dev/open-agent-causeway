// Errors the agent can act on: returned to Rovo as { error } (plus a list of problems) instead of failing the call.

export class InputError extends Error {
  constructor(
    message: string,
    readonly problems: string[] = [],
  ) {
    super(message);
    this.name = "InputError";
  }
}
