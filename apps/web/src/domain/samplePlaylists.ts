/**
 * Opt-in sample playlists strictly for format demonstration and manual testing.
 * Never preloaded as built-in sources on first open.
 */

export const SAMPLE_M3U_NAME = '公开测试节目单 (M3U)';
export const SAMPLE_M3U_CONTENT = `#EXTM3U
#EXTINF:-1 tvg-id="MuxTest.us" tvg-quality="1080p" tvg-country="US" tvg-language="en" group-title="纪录片",Mux 公开测试台
https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8
#EXTINF:-1 tvg-id="MuxTest.us" tvg-quality="720p" tvg-country="US" tvg-language="en" group-title="纪录片",Mux 公开测试台
https://test-streams.mux.dev/x36xhzz/url_6/193039199_mp4_h264_aac_hq_7.m3u8
#EXTINF:-1 tvg-id="Demo.cn" tvg-quality="1080p" tvg-country="CN" tvg-language="zh" group-title="综合",综合示范频道
https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8
#EXTINF:-1 tvg-id="Demo.cn" tvg-quality="720p" tvg-country="CN" tvg-language="zh" group-title="综合",综合示范频道
https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8
#EXTINF:-1 tvg-id="NewsTest.gb" tvg-quality="1080p" tvg-country="GB" tvg-language="en" group-title="新闻",国际新闻测试流
https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8
#EXTINF:-1 tvg-quality="720p" tvg-country="CN" tvg-language="zh" group-title="影视",同名独立频道
https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8
#EXTINF:-1 tvg-quality="1080p" tvg-country="CN" tvg-language="zh" group-title="体育",同名独立频道
https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8
#EXTINF:-1 tvg-id="MusicAmbient.jp" tvg-quality="720p" tvg-country="JP" tvg-language="ja" group-title="音乐",静谧音乐电台
https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8
`;

export const SAMPLE_TXT_NAME = '格式示例 (TXT)';
export const SAMPLE_TXT_CONTENT = `综合,#genre#
示范综合台,https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8$主线路
示范综合台(带令牌),https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8?token=demo$keep
纪录片,#genre#
Mux 测试流,https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8$高清线路
影视,#genre#
开源动画示范,https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8$备用线路
`;
