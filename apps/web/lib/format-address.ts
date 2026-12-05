export function shortenAddress(address: string | null | undefined) {
  if (!address) return "";
  return address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}
