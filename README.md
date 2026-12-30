# 楚汉烽火：立体战棋录 (3D Chinese Chess · Low-Poly Tactical Diorama)

基于 **Three.js + TypeScript + Vite + Blender 5 程序化建模管线** 打造的商业化低多边形（Low-Poly Tactical Diorama）3D 立体中国象棋战棋游戏。

## 核心特性

- **五大定制 3D 全景立体沙盘世界**：
  - `塞外秋风 · 广武原`（折面群山峡谷、微缩万里长城烽燧、木构哨塔与塞外秋林）
  - `桃溪春晓 · 汉中道`（翡翠烟波湖海、喀斯特青峰三叠飞瀑、飞檐汉阙石坊、临水古亭与乌篷扁舟）
  - `冰河铁塞 · 巨鹿原`（极寒冰川深海、多边形浮冰群、尖耸折面冰山、灰岩烽火敌楼与战地拒马）
  - `赤壁熔岩 · 彭城墟`（黑曜玄武岩盆地、赤金岩浆火河、活跃火山锥口、巨剑残碑与赤晶簇）
  - `星夜皇城 · 垓下坛`（九霄星辉镜池、双层逆向自转浑天八卦星轨、浮空飞檐宫阙、盘龙华表宫灯与孔明天灯）
- **七大低多边形可动关节兵种**：帥/將、仕/士、相/象、馬（铁甲战马骑兵）、車、炮（双轮重型攻城火炮 + 炮手）、兵/卒，支持行军步伐、跃河水花、近战劈砍、隔山高抛轰炮与物理击飞。
- **完整商业化玩法矩阵**：
  - **楚汉战役（8 大剧情章节）**：三星挑战目标与通关免费解锁新 3D 沙盘
  - **千古残局（6 大古谱杀局）**：限步绝杀试炼与军师锦囊推演
  - **天梯排位 & 自由演武**：Web Worker 异步 Alpha-Beta 搜索引擎（支持人机、排位、双人同屏与双 AI 观战）
  - **三军军械库 & 功勋殿**：双货币（虎符铜钱 / 战功玉璧）解锁传世军团甲胄涂装、炮火特效与全景沙盘
- **高性能 WebGL 渲染管线**：
  - Blender Draco Level-6 几何压缩 + 本地 WASM 并行解码加载
  - 平面低多边形法线折角 `Cavity + AO` 定制着色器与单材质顶点 PBR 合批（全帧 Draw Calls 降低 80%+）
  - 半分辨率 `N8AO` 屏幕空间环境光遮蔽 + `SMAA` 抗锯齿 + `Mipmap Bloom` 辉光后处理
  - Web Audio API 程序化五声音阶古琴 / 战鼓背景雅乐与金铁火炮音效

## 本地运行与构建

```bash
# 安装依赖
npm install

# 启动本地开发预览
npm run dev

# 生产环境构建
npm run build
```

## Blender 3D 资产自动化生成脚本

如需重新生成 `public/models/` 下的 Draco 压缩 `.glb` 模型（需安装 Blender 5.x）：

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --python blender_scripts/build_board_diorama.py
/Applications/Blender.app/Contents/MacOS/Blender --background --python blender_scripts/build_units_kit.py
/Applications/Blender.app/Contents/MacOS/Blender --background --python blender_scripts/build_world_panoramas.py
```
