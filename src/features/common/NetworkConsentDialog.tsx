import React from "react";
import { ConsentDialog, type ConsentRequest } from "./ConsentDialog";

/** 联网知情许可分为两层：先用三条短说明涵盖服务器可见 IP、HTTP 可被查看或篡改，以及许可可撤销；完整说明再点一下即可展开，内容从未删减，只是折叠。使用移动数据时增加第四条，使同一次确认同时涵盖流量提醒，首次播放只问一次。 */
export const networkConsentRequest = (
  /** 设备当前可能正在使用移动数据。 */
  cellular: boolean,
): ConsentRequest<"allow" | "deny"> => ({
  title: "consent.network.title",
  points: [
    "consent.network.serverAccess",
    "consent.network.httpRisk",
    cellular
      ? "consent.network.mobileDataPossible"
      : "consent.network.mobileDataCost",
    "consent.network.revocable",
  ],
  details: "consent.network.disclosure",
  actions: [
    { label: "common.decline", value: "deny" },
    { label: "common.allow", value: "allow" },
  ],
  dismissValue: "deny",
});

export function NetworkConsentDialog({
  visible,
  cellular,
  onAnswer,
}: {
  visible: boolean;
  cellular: boolean;
  onAnswer: (allowed: boolean) => void;
}) {
  return (
    <ConsentDialog
      visible={visible}
      request={networkConsentRequest(cellular)}
      onAnswer={(value) => onAnswer(value === "allow")}
    />
  );
}
