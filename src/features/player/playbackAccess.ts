import type { Channel } from "../../domain/types";
import { isPrivateNetworkAllowed, isPrivateNetworkUrl } from "../../domain/url";

export function canPlayRoute(
  route: Channel,
  allowPrivate = isPrivateNetworkAllowed(),
) {
  return allowPrivate || !isPrivateNetworkUrl(route.streamUrl);
}

/** 只把已获许可的线路交给播放器，自动切换和记忆线路也遵守当前设置。 */
export function permittedRoutes(
  routes: Channel[],
  allowPrivate = isPrivateNetworkAllowed(),
) {
  return allowPrivate
    ? routes
    : routes.filter((route) => canPlayRoute(route, allowPrivate));
}
