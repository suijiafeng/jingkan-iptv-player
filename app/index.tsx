import Constants from "expo-constants";
import MobileApp from "../src/App";
import TvApp from "../src/features/tv/TvApp";

export default Constants.expoConfig?.extra?.jingkanAndroidTv === true
  ? TvApp
  : MobileApp;
