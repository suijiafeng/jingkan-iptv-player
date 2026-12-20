import type { ConsentRequest } from "./ConsentDialog";

/*
 * 除联网之外的单独知情许可。每个 `details` 都保留完整说明，
 * 绝不缩短；`points` 只用于引入完整内容。
 */

export const LOCAL_NETWORK_CONSENT: ConsentRequest<"deny" | "allow"> = {
  title: "consent.local.title",
  points: ["consent.local.trust", "consent.local.scope"],
  actions: [
    { label: "common.cancel", value: "deny" },
    { label: "consent.local.allow", value: "allow" },
  ],
  dismissValue: "deny",
};

export const ARTWORK_CONSENT: ConsentRequest<"deny" | "allow"> = {
  title: "consent.logos.title",
  points: [
    "consent.logos.serverAccess",
    "consent.logos.mobileData",
    "consent.logos.disableAnytime",
  ],
  details: "consent.logos.disclosure",
  actions: [
    { label: "common.decline", value: "deny" },
    { label: "consent.logos.allow", value: "allow" },
  ],
  dismissValue: "deny",
};
