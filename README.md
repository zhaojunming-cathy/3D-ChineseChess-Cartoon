# 楚汉烽火 · 立体微缩战棋录 (3D Chinese Chess · Low-Poly Tactical Diorama)

**在线试玩 (GitHub Pages)**：<https://zhaojunming-cathy.github.io/3D-ChineseChess-Cartoon/>

基于 **Three.js + TypeScript + Vite + Blender 5 程序化建模管线 + Supabase 多棋种联机协议** 打造的商业化低多边形（Low-Poly Tactical Diorama）3D 立体中国象棋战棋游戏，支持 **PWA 安装到桌面/主屏与 100% 断网离线畅玩**。

## 核心特性

- **全量统一的 3D Low-Poly 微缩沙盘美学**：
  - **五大定制 3D 云海悬岛世界**：`塞外秋风 · 广武原`（飘落立体秋叶）、`桃溪春晓 · 汉中道`（飞樱碧水）、`冰河铁塞 · 巨鹿原`（六棱飞雪）、`赤壁熔岩 · 彭城墟`（升腾火星）、`星夜皇城 · 垓下坛`（冉冉升空的 3D 发光孔明天灯）。
  - **七大可动关节微缩兵种**：帥/將、仕/士、相/象、馬（铁甲战马骑兵）、車、炮（双轮重型攻城火炮 + 炮手）、兵/卒，支持点选悬浮呼吸、八角鎏金底座、立体棱柱落点、四戟吃子准星、隔山高抛轰炮与物理击飞。
  - **同源 3D 微缩雕像 UI 与 92%+ 纯净棋盘 HUD**：彻底摒弃平面 2D 线框图标与冗长网页表单，全套 21 枚按钮、敌帅雕像、立体帥/將令牌与青铜玉璧器物均由同源 3D 模型与腔体着色烘焙，桌面端与手机竖屏一屏触控无遮挡。
- **四大核心玩法模式**：
  - **楚汉战役（8 大历史剧情章节）**：定制 16:9 3D 微缩战役插画、自动绑定章节浮岛天气与三星挑战解锁机制。
  - **千古残局（6 大古谱杀局）**：限步绝杀试炼与本地军师锦囊推演。
  - **3D 演武点将台（天梯排位 & 同屏双人）**：Web Worker 异步 Alpha-Beta 搜索引擎驱动三档 3D 敌帅雕像（`新兵巡尉` / `百战校尉` / `兵仙大帅`）及面对面同屏双人对弈。
  - **好友实时联机（Supabase `game_id: 'xiangqi'`）**：建房自动随机抽取五境 3D 云海战场，支持 8 位房间码、直连分享链接与本地离线二维码入局，内置 WebRTC P2P 直连 + 云端滑动窗口幂等中继双通道、90 秒断线刷新保座、快捷军令气泡、悔棋/言和/投子认负及终局换边再战。
- **全离线 PWA 与高性能 WebGL 渲染管线**：
  - 构建期自动生成带 SHA-256 指纹的 `sw.js`，全量预缓存 HTML/CSS/JS、Draco 压缩 `.glb`、本地 WASM 解码器、AI Worker 与全部 3D 雕像/插画资源，首次访问后无网亦可秒开畅玩全部单机模式。
  - Blender Draco Level-6 几何压缩 + 平面法线折角 `Cavity + AO` 定制着色器 + 半分辨率 `N8AO` / `SMAA` / `Mipmap Bloom` 后处理 + Web Audio API 程序化落子金铁与重炮音效。

## 本地运行、测试与生产构建

```bash
# 安装依赖
npm install

# 启动本地开发预览
npm run dev

# 运行象棋联机编码、合法棋谱回放与 Supabase 实连单测
npm test

# 生产环境构建（自动生成全资源离线预缓存 dist/sw.js）
npm run build

# 预览生产包（可验证 PWA 安装与 Offline 断网运行）
npm run preview
```

## Blender 3D 资产自动化生成脚本

如需重新生成 `public/models/` 下的 Draco 压缩 `.glb` 模型（需安装 Blender 5.x）：

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --python blender_scripts/build_board_diorama.py
/Applications/Blender.app/Contents/MacOS/Blender --background --python blender_scripts/build_units_kit.py
/Applications/Blender.app/Contents/MacOS/Blender --background --python blender_scripts/build_world_panoramas.py
```
