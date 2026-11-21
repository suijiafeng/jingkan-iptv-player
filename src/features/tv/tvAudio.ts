import { NativeModules } from "react-native";

interface TvVolume {
  volume: number;
  max: number;
  fixed: boolean;
}

interface TvAudioModule {
  adjustVolume(direction: -1 | 1): Promise<TvVolume>;
}

export async function adjustTvVolume(direction: -1 | 1): Promise<TvVolume> {
  const audio = NativeModules.TvAudio as TvAudioModule | undefined;
  if (!audio) throw new Error("TV audio module is unavailable");
  return audio.adjustVolume(direction);
}
