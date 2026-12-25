export const DISCORD_PUBLIC_KEY_FALLBACK: string;
export function hexToBytes(hex: string): Uint8Array | null;
export function discordPublicKeys(): string[];
export function verifyDiscordSignature(
  rawBody: string,
  signatureHex: string | null,
  timestamp: string | null,
): boolean;
export default function handler(request: Request): Promise<Response>;
