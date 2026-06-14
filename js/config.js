export const ASR_WS_URL = "ws://" + location.hostname + ":8787/asr";
export const TARGET_SAMPLE_RATE = 16000;

export const STYLE_PRESETS = {
  warm: {
    label: "绘本",
    prefix: "根据线稿构图生成温暖可爱的儿童绘本插画，保持物体位置与颜色：",
    pattern: /绘本风格|温暖可爱|儿童绘本|默认风格|绘本$/,
  },
  watercolor: {
    label: "水彩",
    prefix: "根据线稿构图生成水彩手绘风格画面，柔和晕染，保持物体位置与颜色：",
    pattern: /水彩风格|水彩画|水彩手绘|水彩$/,
  },
  flat: {
    label: "扁平",
    prefix: "根据线稿构图生成扁平矢量风格画面，干净色块，保持物体位置与颜色：",
    pattern: /扁平风格|扁平插画|矢量风格|色块风格|扁平$/,
  },
  realistic: {
    label: "写实",
    prefix: "根据线稿构图生成写实摄影风格画面，自然光影，保持物体位置与颜色：",
    pattern: /写实风格|写实照片|真实风格|照片风格|写实$/,
  },
  anime: {
    label: "动漫",
    prefix: "根据线稿构图生成日系动漫风格画面，保持物体位置与颜色：",
    pattern: /动漫风格|二次元|日系动画|动漫$/,
  },
  cyberpunk: {
    label: "赛博",
    prefix: "根据线稿构图生成赛博朋克科幻风格画面，霓虹光影，保持物体位置与颜色：",
    pattern: /赛博朋克|科幻风格|赛博风格|赛博$/,
  },
};

export const HELP_TEXT = "指令：①「小画」唤醒；②草图：「开始」→ 意象与位置 →「结束」；"
  + "③「生成」渲染图片；④「风格」选画风（或直说水彩风格等）；"
  + "⑤「重新生成」/「编辑 Prompt」管理构图 Prompt；"
  + "⑥「撤销」；⑦「返回」；⑧「清空画布」；⑨「保存」。";

export const RETRY_HINT = "可尝试：「开始」→「靠左画一只红色的猪，中间正上方画一个黄色的太阳」→「结束」";

export const STYLE_PICK_PATTERN = /^风格$|^切换风格$|^选择风格$/;
export const PROMPT_REBUILD_PATTERN = /重新生成|刷新\s*prompt|按构图生成|从构图重新生成/i;
export const PROMPT_EDIT_PATTERN = /编辑\s*prompt|修改\s*prompt|改\s*prompt|口述\s*prompt/i;
export const SUB_MODE_TIMEOUT_MS = 10000;

export const WAKE_PATTERN = /小画|小话|校画/;
export const START_PATTERN = /^开始$/;
export const END_PATTERN = /(?:^|[。，！？、.])结束[。，！？、.\s]*$|^结束[。，！？、.\s]*$/;
export const HELP_PATTERN = /帮助|使用说明|命令列表/;
export const SKETCH_MODE_PATTERN = /草图模式|切换到草图|进入草图/;
export const RENDER_MODE_PATTERN = /渲染模式|切换到渲染|进入渲染/;
export const GENERATE_PATTERN = /生成|上色|成画/;

export const RENDER_MAX_WAIT_SEC = 120;
export const RENDER_CLIENT_TIMEOUT_MS = 125000;
export const MAX_UI_HISTORY = 8;

export const MAX_HISTORY = 30;

export const UNDO_PATTERN = /撤销上一步指令|撤销上一步|撤销/;
export const REDO_PATTERN = /返回上一步|^返回$/;
export const CLEAR_PATTERN = /清空画布/;
export const SAVE_PATTERN = /^保存$/;

export const WANX_MIN_PX = 512;
export const WANX_MAX_PX = 4096;

export const DRAW_INTENT = /画|绘|绘制|描|画个|画一个|画一条|画一面|帮我画|给我画|需要.{0,4}(?:圆|圈|方|矩|三角|线|星|箭|椭圆|多边形|形)/;
export const COLOR_MAP = {
  红: "red", 红色: "red", 蓝: "blue", 蓝色: "blue",
  绿: "green", 绿色: "green", 黄: "yellow", 黄色: "yellow",
  黑: "black", 黑色: "black", 白: "white", 白色: "white",
  紫: "purple", 紫色: "purple", 橙: "orange", 橙色: "orange",
};

export const COLOR_HINT_ORDER = ["红色", "蓝色", "绿色", "黄色", "黑色", "白色", "紫色", "橙色", "红", "蓝", "绿", "黄", "黑", "白", "紫", "橙"];

export const IMAGERY_LABELS = [
  { label: "猪", glyph: "pig", pattern: /猪/ },
  { label: "猴子", glyph: "monkey", pattern: /猴子|猴(?!子)/ },
  { label: "树", glyph: "tree", pattern: /树|大树/ },
  { label: "太阳", glyph: "sun", pattern: /太阳/ },
  { label: "云", glyph: "cloud", pattern: /云/ },
  { label: "花", glyph: "flower", pattern: /花/ },
  { label: "车", glyph: "car", pattern: /车|汽车|小车/ },
  { label: "小狗", glyph: "dog", pattern: /小狗|狗/ },
  { label: "小猫", glyph: "cat", pattern: /小猫|猫/ },
  { label: "兔", glyph: "rabbit", pattern: /兔/ },
  { label: "鸟", glyph: "bird", pattern: /鸟/ },
  { label: "鱼", glyph: "fish", pattern: /鱼/ },
  { label: "房子", glyph: "house", pattern: /房子|小屋|房屋/ },
];

export const SKETCH_LAYOUT_SLOTS = [
  { anchor: "left", x: 160, y: 250 },
  { anchor: "center", x: 400, y: 250 },
  { anchor: "right", x: 640, y: 250 },
  { anchor: "top-center", x: 400, y: 80 },
  { anchor: "bottom-center", x: 400, y: 420 },
];

export const POSITION_COORDS = {
  "top-left": { x: 120, y: 80 },
  "top-right": { x: 680, y: 80 },
  "bottom-left": { x: 120, y: 420 },
  "bottom-right": { x: 680, y: 420 },
  "top-center": { x: 400, y: 80 },
  "bottom-center": { x: 400, y: 420 },
  left: { x: 160, y: 250 },
  right: { x: 640, y: 250 },
  center: { x: 400, y: 250 },
  top: { x: 400, y: 110 },
  bottom: { x: 400, y: 400 },
};

export const POSITION_ANCHOR_RULES = [
  { anchor: "top-left", pattern: /左上角/ },
  { anchor: "top-right", pattern: /右上角/ },
  { anchor: "bottom-left", pattern: /左下角/ },
  { anchor: "bottom-right", pattern: /右下角/ },
  { anchor: "top-center", pattern: /中间正上方|正上方|顶部居中|中间上方/ },
  { anchor: "bottom-center", pattern: /中间正下方|正下方|底部居中|中间下方/ },
  { anchor: "left", pattern: /靠左|左边|左侧/ },
  { anchor: "right", pattern: /靠右|右边|右侧/ },
  { anchor: "center", pattern: /中间|居中|中央|中心/ },
  { anchor: "top", pattern: /上边|上方|上面|顶部|天空/ },
  { anchor: "bottom", pattern: /下边|下方|下面|底部/ },
];

export const ANCHOR_LABELS = {
  "top-left": "左上角",
  "top-right": "右上角",
  "bottom-left": "左下角",
  "bottom-right": "右下角",
  "top-center": "中间正上方",
  "bottom-center": "中间正下方",
  left: "靠左",
  right: "靠右",
  center: "中间",
  top: "上方",
  bottom: "下方",
  beside: "旁边",
  above: "上方",
  below: "下方",
  auto: "自动布局",
};

export const IMAGERY_NOISE_WORDS = /我想画|我要画|帮我画|给我画|画|绘|绘制|一个|一只|一座|一条|一幅|在|靠|的|了|啦|吧|呢|点|一下/g;
export const IMAGERY_POSITION_WORDS = /左边|右侧|靠左|靠右|中间正上方|中间正下方|正上方|正下方|中间|上方|下面|旁边|左上角|右上角|左下角|右下角|顶部|底部|天空|左侧|右边|上边|下边|居中|中央|中心|顶部居中|底部居中|中间上方|中间下方/g;
export const IMAGERY_COLOR_WORDS = /红色|蓝色|绿色|黄色|黑色|白色|紫色|橙色|红|蓝|绿|黄|黑|白|紫|橙/g;

export const KNOWN_SKETCH_GLYPHS = new Set([
  "pig", "tree", "sun", "cloud", "flower", "car", "dog", "cat",
  "rabbit", "bird", "fish", "monkey", "house", "generic",
]);

export const VALID_POSITION_ANCHORS = new Set([
  "top-left", "top-right", "bottom-left", "bottom-right",
  "top-center", "bottom-center", "left", "right", "center", "top", "bottom",
  "beside", "above", "below", "auto",
]);

export const SKETCH_STYLE = {
  strokeStyle: "#9ca3af",
  lineWidth: 1.5,
  globalAlpha: 0.88,
};

export const LLM_CACHE_MAX = 50;
