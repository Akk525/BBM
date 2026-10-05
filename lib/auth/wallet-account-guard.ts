export function walletAccountMismatch(
  authenticatedAddress: string | null,
  connectedAddress: string | undefined,
  connectionStatus: string,
): boolean {
  return (
    authenticatedAddress !== null &&
    connectionStatus === "connected" &&
    connectedAddress !== undefined &&
    authenticatedAddress.toLowerCase() !== connectedAddress.toLowerCase()
  );
}

export function isMutationForm(form: HTMLFormElement): boolean {
  return form.method.toLowerCase() !== "get";
}
