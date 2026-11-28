import type { ParsedInput } from "./types";

/**
 * Auto-detects what the user pasted. Accepts:
 * - Video URLs: youtube.com/watch?v=, youtu.be/, /shorts/, /live/, /embed/
 * - A bare 11-character video ID
 * - Channel URLs: /channel/UC..., /@handle, /user/name, /c/name
 * - A bare @handle or a bare channel ID (UC + 22 chars)
 *
 * Pure function with no dependencies so the client can use it for the live
 * "Detected: ..." hint and the server can use it for the real request.
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
// YouTube handles: 3-30 chars of letters, digits, underscore, hyphen, period.
const HANDLE = /^@?[\p{L}\p{N}._-]{3,30}$/u;

const YT_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

export function parseInput(raw: string): ParsedInput | null {
  const input = raw.trim();
  if (!input) return null;

  // Bare identifiers (no slashes, no dots that look like a domain).
  if (!input.includes("/") && !input.includes(".com") && !input.includes("youtu.be")) {
    if (CHANNEL_ID.test(input)) return { kind: "channel", by: "id", channelId: input };
    if (input.startsWith("@") && HANDLE.test(input)) {
      return { kind: "channel", by: "handle", handle: input.slice(1) };
    }
    if (VIDEO_ID.test(input)) return { kind: "video", videoId: input };
    return null;
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (!YT_HOSTS.has(url.hostname.toLowerCase())) return null;

  const parts = url.pathname.split("/").filter(Boolean);

  // youtu.be/<id>
  if (url.hostname.toLowerCase().endsWith("youtu.be")) {
    const id = parts[0];
    return id && VIDEO_ID.test(id) ? { kind: "video", videoId: id } : null;
  }

  // youtube.com/watch?v=<id>
  const v = url.searchParams.get("v");
  if (parts[0] === "watch" && v && VIDEO_ID.test(v)) return { kind: "video", videoId: v };

  // /shorts/<id>, /live/<id>, /embed/<id>, /v/<id>
  if (["shorts", "live", "embed", "v"].includes(parts[0] ?? "") && parts[1] && VIDEO_ID.test(parts[1])) {
    return { kind: "video", videoId: parts[1] };
  }

  // /channel/UC...
  if (parts[0] === "channel" && parts[1] && CHANNEL_ID.test(parts[1])) {
    return { kind: "channel", by: "id", channelId: parts[1] };
  }

  // /@handle (possibly followed by /videos, /shorts, ...)
  if (parts[0]?.startsWith("@")) {
    const handle = decodeURIComponent(parts[0]).slice(1);
    return HANDLE.test(handle) ? { kind: "channel", by: "handle", handle } : null;
  }

  // Legacy /user/<name>
  if (parts[0] === "user" && parts[1]) return { kind: "channel", by: "username", username: parts[1] };

  // Legacy /c/<custom>: most custom URLs now map to the same handle.
  if (parts[0] === "c" && parts[1]) {
    return { kind: "channel", by: "handle", handle: decodeURIComponent(parts[1]) };
  }

  return null;
}

/** Short, human description of a parsed input for the live hint under the box. */
export function describeInput(parsed: ParsedInput): string {
  if (parsed.kind === "video") return `A single video (ID ${parsed.videoId})`;
  if (parsed.by === "handle") return `A channel, by handle @${parsed.handle}`;
  if (parsed.by === "username") return `A channel, by legacy username ${parsed.username}`;
  return `A channel, by ID ${parsed.channelId}`;
}
