import type { Channel } from "../../domain/types";
import type { Repository } from "../../data/repository";
import { uniqueStreams } from "../../domain/channelSources";
import { displayRoutes } from "../player/sourceFailover";

/** 保持原换台顺序；来源改变后用仍可见的线路替换旧代表行。 */
export function reconcilePlaybackQueue(
  queue: Channel[],
  visible: Channel[],
): Channel[] {
  const byGroup = new Map(
    visible
      .filter((row) => row.active)
      .map((row) => [row.groupKey ?? row.id, row]),
  );
  const seen = new Set<string>();
  return queue.flatMap((row) => {
    const key = row.groupKey ?? row.id;
    const fresh = byGroup.get(key);
    if (!fresh || seen.has(key)) return [];
    seen.add(key);
    return [fresh];
  });
}

/** 在点播读取期间发生目录变更时重读，避免用旧行重新播放已隐藏线路。 */
export async function readPlaybackSelection(
  repo: Pick<Repository, "getChannel" | "listChannelSources" | "listChannels">,
  channel: Channel,
  queue: Channel[],
  initialVersion: number,
  directoryVersion: () => number,
  isWanted: () => boolean,
): Promise<{ sources: Channel[]; queue: Channel[] } | null> {
  while (isWanted()) {
    const version = directoryVersion();
    const fresh = await repo.getChannel(channel.id);
    if (!isWanted()) return null;
    const sources = displayRoutes(
      uniqueStreams(
        await repo.listChannelSources(
          fresh?.groupKey ?? channel.groupKey ?? channel.id,
          channel.id,
        ),
        channel.id,
      ),
    );
    if (!isWanted()) return null;
    const currentQueue =
      version === initialVersion
        ? queue.filter((row) => row.active)
        : reconcilePlaybackQueue(queue, await repo.listChannels());
    if (!isWanted()) return null;
    if (version === directoryVersion()) return { sources, queue: currentQueue };
  }
  return null;
}
