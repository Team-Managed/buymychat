const configuredBase = process.env.NEXT_PUBLIC_BUYMYCHAT_API_URL?.trim();

export const publicApiBase = (configuredBase || "https://buymychat.vercel.app").replace(/\/+$/, "");

export function publicApiUrl(path: string) {
  return `${publicApiBase}${path.startsWith("/") ? path : `/${path}`}`;
}
