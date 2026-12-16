import { safeMediaUrl } from "../lib/security/security.ts";
import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import { manifestMediaAuthorizationRule } from "../lib/media/media-authorization.ts";
import type { EmbedAuthorizationRule } from "../lib/media/embed-player.ts";


const MAX_MEDIA_AUTHORIZATION_SOURCE_LENGTH = 240;

function isOwnBlobUrl(
  value: unknown,
  expectedOrigin: string,
): value is string {
  if (typeof value !== "string") {
    return false;
  }

  try {
    const url = new URL(value);

    return (
      url.protocol === "blob:" && url.origin === new URL(expectedOrigin).origin
    );
  } catch {
    return false;
  }
}

function isSafeDownloadTarget(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_MEDIA_AUTHORIZATION_SOURCE_LENGTH
  ) {
    return false;
  }

  const hasUnsafePath =
    value.startsWith("/") ||
    value.includes("\\") ||
    value.split("/").includes("..");

  return !hasUnsafePath;
}

function toMutableSessionRule(
  rule: EmbedAuthorizationRule,
  ruleId: number,
): chrome.declarativeNetRequest.Rule {
  return {
    ...rule,
    id: ruleId,
    action: {
      ...rule.action,
      requestHeaders: rule.action.requestHeaders.map((header) => ({
        ...header,
      })),
    },
    condition: {
      ...rule.condition,
      resourceTypes: [...rule.condition.resourceTypes],
    },
  };
}

function isAllowedDownloadTargetUrl(
  value: unknown,
  expectedOrigin: string,
): value is string {
  if (isOwnBlobUrl(value, expectedOrigin)) {
    return true;
  }

  const safe = safeMediaUrl(value);

  return Boolean(safe && isDirectVideoUrl(safe));
}

export function createMediaAuthorizationService(
  mediaAuthorizationRuleId: number,
) {
  async function authorizeMediaUrl(
    mediaUrl: string,
    sourceUrl: string,
    ruleId = mediaAuthorizationRuleId,
  ): Promise<void> {
    const rule = manifestMediaAuthorizationRule(
      mediaUrl,
      sourceUrl,
      chrome.runtime.id,
    );

    const sessionRule = rule ? toMutableSessionRule(rule, ruleId) : null;

    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [ruleId],
      ...(sessionRule ? { addRules: [sessionRule] } : {}),
    });
  }

  async function authorizeDownloadMedia(download: {
    readonly url: string;
    readonly sourceUrl?: string;
  }): Promise<void> {
    await authorizeMediaUrl(download.url, download.sourceUrl || "");
  }

  return Object.freeze({
    isAllowedDownloadTargetUrl,
    isSafeDownloadTarget,
    toMutableSessionRule,
    authorizeMediaUrl,
    authorizeDownloadMedia,
  });
}
