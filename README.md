<h1 align="center">
  <img src="./docs/images/bpex.svg" width="40" alt="">
  BPEX · 边境突围
</h1>

<p align="center">
  <strong>一个 HTML 文件，60 人空降赤砂峡谷。</strong><br>
  单人离线战术射击 · 你与两名 AI 队友并肩作战，迎战 19 支 AI 小队
</p>

<p align="center">
  <a href="https://x66ccff.github.io/Bpex/"><strong>▶ 在线试玩</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/x66ccff/Bpex/raw/refs/heads/main/index.html"><strong>↓ 下载离线版</strong></a>
  &nbsp;·&nbsp;
  <a href="#操作速查">操作速查</a>
  &nbsp;·&nbsp;
  <a href="#本地开发">本地开发</a>
</p>

[![夜枭在中央中继站前启动声呐，蓝色扫描波穿过货场](./docs/images/sonar.jpg)](https://x66ccff.github.io/Bpex/)

**离线版只有一个 HTML 文件，大小不到 1 MB。** 右键点击上方「下载离线版」，选择「链接另存为」，保存为 `index.html`。也可以打开 [GitHub 文件页](./index.html)，点击右上角的 **Download raw file**。

在 Windows 或 macOS 上用新版 Chrome 打开 `index.html`，保持 WebGL 2 可用。Three.js、模型、材质、136 条中文对白与播报、音效和三段原创配乐全部内嵌。单独复制这一个文件就能断网游玩，无需安装依赖或启动服务器。

## 小队作战

- **生命恢复**　受伤后找掩体，连续 5 秒未受伤便开始每秒恢复 5 点生命，直到回满。护甲替你挡住子弹时也会重新计时。背包里无需备药。
- **交火回甲**　对未倒地的敌人造成伤害，按实际伤害的 25% 恢复护甲。击倒额外回 30 点，受当前护甲上限限制。补枪和淘汰没有额外奖励。双方小队遵循同一规则。
- **护甲进化**　白甲开局。打中未倒地的对手，累计有效伤害达到 150、450、1200 时依次进化成蓝、紫、红甲。同一目标连续命中会合并数字，碎甲时显示裂盾图标。
- **协同集火**　开镜时，队友会尽量绕开你的射线，必须横穿时会低头通过。听到队友报点后，跟着侧袭箭头转身。敌人碎甲或残血时，队友可能连续标点。敌人躲进掩体后，标记留在最后目击点。累计淘汰达到 3 人后，右上角显示全场击杀王。
- **空投补给**　沿橙色标记寻找空投，用 `E` 领取红甲、特装武器和便携式复活器。队友淘汰后，在开阔地按住 `H` 引导他们重返战场。
- **借树隐蔽**　浓密的树冠能挡住敌人的视线，子弹仍能穿过树叶。树倒下后，敌人会从露出的缺口重新寻找目标。
- **接敌与撤退**　默认精英难度，可在大厅选择噩梦。听到手雷警告时向侧面冲刺或躲到实体掩体后面。近距离爆炸会将角色掀离地面。启用按住瞄准时，保持按下右键，起身后会重新开镜。

## 打穿掩体，抢下空投

<table>
  <tr>
    <td width="50%"><img src="./docs/images/breach.jpg" alt="步枪打穿黄黑相间的混凝土路障中段，碎块从缺口滚落"></td>
    <td width="50%"><img src="./docs/images/cargo.jpg" alt="空投舱的顶盖和门板向外飞出，红色信标仍标出物资位置"></td>
  </tr>
  <tr>
    <td valign="top"><strong>给自己开条路</strong><br>集中火力打穿路障中段，两端还能挡子弹。近处引爆手雷能炸开整排路障、破坏建筑，并在地面留下弹坑。</td>
    <td valign="top"><strong>箱体破损也能搜刮</strong><br>先看空投上方的装备图标。即使舱门和支柱都被打飞，仍可沿信标靠近底座，按 E 回收物资。</td>
  </tr>
</table>

拿到空投后，按 **1** 使用百发转管机枪「熔芯」，按 **2** 切换本次空投的另一件武器。

| 特装武器 | 适合的打法 |
| --- | --- |
| 断层 · 磁轨重炮 | 单发基础伤害 110，100 发弹匣，适合在远处截击。 |
| 震岳 · 榴弹炮 | 弹药无限，弹体接触目标后爆炸。先炸开掩体，再推进。 |
| 赤霄 · 激光重剑 | 单刀基础伤害 200，挥刀时向前突进，沿途能同时命中并排的敌人。 |

<table>
  <tr>
    <td width="50%"><img src="./docs/images/beacon.jpg" alt="从高处望向峡谷，一道红色光柱标出掉落的特装武器"></td>
    <td width="50%"><img src="./docs/images/salvage.jpg" alt="死亡箱旁的红色武器架上留着一把激光重剑"></td>
  </tr>
  <tr>
    <td valign="top"><strong>跟着红光找武器</strong><br>携带特装武器的人被淘汰后，装备会留在原地。队友也能捡取。噩梦难度下，敌人会和你争抢空投与遗落武器。</td>
    <td valign="top"><strong>靠近按 E 接手</strong><br>武器保留上一位使用者的剩余弹量。身上已有特装武器时，原来那套会留在地上，方便队友接手。</td>
  </tr>
</table>

## 从倒地到夺冠

处决、被处决、救人和被救都保留第一人称视角。靠近倒地的人，准星旁会提示你按住 **E** 能做什么。

<table>
  <tr>
    <td width="50%"><img src="./docs/images/finisher.jpg" alt="岚锋一记升龙拳把对手击飞，右拳拖出橙色火光"></td>
    <td width="50%"><img src="./docs/images/rescue.jpg" alt="岚锋抓住夜枭的手腕往上拉，医疗腕带亮起绿光"></td>
  </tr>
  <tr>
    <td valign="top"><strong>处决对手</strong><br>按住 E 6 秒，旋踢接连拳，最后用升龙拳收尾。成功后生命和当前等级的护甲全部回满。松手或受到交战伤害会中断，毒圈伤害不会打断处决。</td>
    <td valign="top"><strong>拉起队友</strong><br>按住 E 3 秒，握住队友的手腕把人从地上拉起。救援期间暂停流血计时。枪伤、爆炸和毒圈仍会扣血，施救者倒地或目标被淘汰时救援结束。</td>
  </tr>
  <tr>
    <td><img src="./docs/images/recovery.jpg" alt="从倒地视角看夜枭伸手救援，无线电字幕显示「抓紧，一起走」"></td>
    <td><img src="./docs/images/champions.jpg" alt="冠军小队三人在金色旗帜前庆祝胜利，名牌显示各自的淘汰和伤害"></td>
  </tr>
  <tr>
    <td valign="top"><strong>给队友争取时间</strong><br>看到队友被处决，击中正在处决的敌人就能救场。自己淘汰后可以按 E 切换观战，幸存队友会争取空投，部署便携式复活器召回你。</td>
    <td valign="top"><strong>打到最后一支小队</strong><br>三人全倒，小队出局。夺冠后按空格提前进入高光回放，按 Enter 直接查看小队战报。</td>
  </tr>
</table>

### 你的五秒高光

游戏会找出全局得分最高的连续 **5 秒**。每段得分等于 **有效伤害 + 100 × 击倒数**。打掉敌人的最后一点生命计入伤害，倒地后的补枪不计入高光或战报总伤，淘汰也不另加分。

<table>
  <tr>
    <td width="50%"><img src="./docs/images/duo.jpg" alt="双击倒回放中，玩家从第一个倒地目标转火另一名敌人"></td>
    <td width="50%"><img src="./docs/images/orbit.jpg" alt="回放末尾镜头绕到岚锋正面，保留最后一帧的步枪与姿态"></td>
  </tr>
  <tr>
    <td valign="top"><strong>300 伤害，2 次击倒，500 分</strong><br>这段交火里，两名敌人先后倒地。即使几秒后才完成淘汰，分数也留在你击倒对手的那一刻。</td>
    <td valign="top"><strong>从枪口切回正脸</strong><br>回放用当时的位置、姿态、武器和场景状态重新渲染。中间隐藏 HUD，最后镜头绕到角色面前定格，再进入战报。</td>
  </tr>
</table>

大厅、跳伞和夺冠各有配乐，设置里可单独调整音乐音量。

## 第一次空降

在大厅选好英雄和难度，点击「开始对局」。你是跳伞指挥官，先按 `M` 打开地图，用鼠标中键标出落点。再按一次 `M` 关掉地图，按 `E` 带队出舱。

<table>
  <tr>
    <td width="50%"><img src="./docs/images/skydive.jpg" alt="三人小队编队滑翔，俯瞰峡谷里的风机、建筑群和公路"></td>
    <td width="50%"><img src="./docs/images/frag.jpg" alt="队友在货柜之间展开，玩家预瞄破片手雷的落点"></td>
  </tr>
  <tr>
    <td valign="top"><strong>空中选路线</strong><br>用 WASD 调整航向，压低视角加速。两名队友会跟随你滑翔，接近地面时自动减速。</td>
    <td valign="top"><strong>落地抢掩体</strong><br>靠近补给箱自动拾取一枚手雷，最多携带 4 枚。遇到躲在箱后的敌人，按 G 拿出手雷，白圈标出反弹点，红圈标出预计起爆位置。</td>
  </tr>
</table>

开阔地用 **AR-30「疾隼」** 点射，进屋前换 **SG-08「碎岩」**。想快速穿过街道，按住 `Shift` 疾跑，接 `Ctrl` 滑铲，再按 `Space` 起跳保留惯性。留意左上角的缩圈倒计时，提前给队友标出下一处掩体。

## 抢占高地

<table>
  <tr>
    <td width="50%"><img src="./docs/images/relief.jpg" alt="战术地图显示天穹观测站的位置、屋顶标高与相对高差，右侧列出升降索和空投图例"></td>
    <td width="50%"><img src="./docs/images/hoist.jpg" alt="岚锋扣住黄色升降索，越过屋檐俯瞰中央货场"></td>
  </tr>
  <tr>
    <td valign="top"><strong>先看高差</strong><br>按 M 打开战术地图。等高线每隔 3 米一条。把光标移到屋顶，左侧会显示它比你高多少。中键标记集合点。</td>
    <td valign="top"><strong>沿黄索上楼</strong><br>地图上的双箭头标出 21 处升降索。在索底或屋顶轻按 E，途中按空格跳离。双方小队都能沿索追击和救援。</td>
  </tr>
</table>

## 选择英雄

<table>
  <tr>
    <td width="33%"><img src="./docs/images/gale.jpg" alt="岚锋，橙红色突击装甲和封闭式头盔"></td>
    <td width="33%"><img src="./docs/images/nightjar.jpg" alt="夜枭，蓝色兜帽和多目侦察镜"></td>
    <td width="33%"><img src="./docs/images/egret.jpg" alt="白鹭，绿白色医疗护甲和护目镜"></td>
  </tr>
  <tr>
    <th>岚锋 · 突击</th>
    <th>夜枭 · 侦察</th>
    <th>白鹭 · 支援</th>
  </tr>
  <tr>
    <td valign="top"><kbd>Q</kbd> <strong>矢量突进</strong><br>沿移动方向冲刺约 6 米，能侧移出火线，也能贴近敌人。</td>
    <td valign="top"><kbd>Q</kbd> <strong>声呐探测</strong><br>标记 55 米内的敌人，持续 5 秒。进楼前先扫一遍。</td>
    <td valign="top"><kbd>Q</kbd> <strong>修复脉冲</strong><br>为自己和 22 米内的队友各恢复最多 45 点护盾。</td>
  </tr>
  <tr>
    <td valign="top"><kbd>Z</kbd> <strong>极速领域</strong><br>全队提速 12 秒，期间突进冷却缩短至 2 秒。</td>
    <td valign="top"><kbd>Z</kbd> <strong>天眼追踪</strong><br>追踪全图敌人 16 秒，便于判断下一次转移的方向。</td>
    <td valign="top"><kbd>Z</kbd> <strong>生命链接</strong><br>立即扶起倒地队友。接下来 10 秒，全队自动回血和伤害回甲速度翻倍，回血仍需连续 5 秒未受伤。</td>
  </tr>
</table>

## 操作速查

| 用途 | 按键 |
| --- | --- |
| 移动 | `W A S D` 移动或滑翔转向，`Shift` 疾跑，`3` 收起武器后移速提高 16% |
| 身法 | `C` 切换蹲伏，按住左 `Ctrl` 蹲伏，疾跑中蹲下触发滑铲。按 `Space` 跳跃，空中再按一次二段跳。向前跳起时按住 `Space` 攀越矮墙 |
| 射击 | 左键开火，右键或 `F` 切换开镜。设置里可改为按住右键瞄准 |
| 武器 | `1` 步枪，`2` 霰弹枪，滚轮切枪，`B` 切换步枪单发或全自动，`R` 换弹，翻越或被击飞时按下会等双手腾出后执行。弹膛内还有子弹时可按开火取消等待。`N` 检视 |
| 进攻 | `V` 挥拳，`G` 取出或收回手雷，左键投掷 |
| 技能 | `Q` 战术技能，`Z` 绝招 |
| 救援 | 靠近倒地队友后按住 `E` 救援，使用便携式复活器时按住 `H` 召回被淘汰的队友 |
| 交互 | 按住 `E` 处决，轻按 `E` 开箱、领取空投、捡取特装武器或搭乘升降索，观战时轻按 `E` 切换队友 |
| 指令 | 中键标点，双击报敌，长按选择前往、集火、跟随或固守 |
| 界面 | `E` 跳伞，`M` 战术地图，`Tab` 背包，`Esc` 暂停 |

## 单文件是怎么做的

| 模块 | 实现 |
| --- | --- |
| [地图](./src/world/) | 用代码生成岩壁、工业区、货柜和地面磨损。碰撞体、补给点和 AI 寻路共用地图布局。 |
| [画面](./src/render/) | GPU 生成 PBR 贴图，通过三平面映射铺到几何体上。HDR 管线合成环境光遮蔽、泛光和色调映射，云影与技能波纹依照场景深度投射。 |
| [动作](./src/game/) | 角色共享骨骼网格，根据距离切换模型。近处用逆向运动学处理握枪与落脚。手雷预瞄会计算移动惯性、碰撞和反弹。 |
| [声音](./src/audio/) | Web Audio 混合程序化合成声与内嵌的 Opus 音效、中文对讲机语音和配乐。枪声根据墙距、遮挡和室内外空间产生不同的反射与尾音。 |

[**打击感与声音设计**](./docs/audio-feedback.md) · 枪声合成、碎甲粒子、受击动作、开发试听页与研究资料。

## 本地开发

只想玩可以直接打开 [在线版](https://x66ccff.github.io/Bpex/)。修改源码时，用 Node.js 24 或更高版本及 npm 在项目根目录构建。

```bash
npm ci
npm run build
```

构建后运行 `node --test src/test/*.test.js`，检查离线解包、伤害统计、恢复、高光计分、声源定位、密集交火和树冠遮挡。开发时可运行 `npm run watch`，保存 `src/` 下的文件后会自动重建。

[构建脚本](./build.mjs) 用 esbuild 打包脚本和样式，再把游戏代码、Opus 音轨与解码器一同嵌入根目录的 [`index.html`](./index.html)。构建时通过 JavaScript 压缩，浏览器用[内嵌解码器](./scripts/lzma.mjs)本地解包。开发者和玩家都无需另装压缩工具。生产构建达到 **1,000,000 字节** 就会报错。[README 截图](./docs/images/) 仅用于展示，不参与游戏打包。

## 致谢

- [Megasu/jimao-3a-game](https://github.com/Megasu/jimao-3a-game) 和 Felix Rieseberg 的原作 *Saltline* 为单文件封装、程序化材质、HDR 后处理和分层枪声提供了参考。
- [andrewtdiz/anime-meadow](https://github.com/andrewtdiz/anime-meadow) 启发了程序化地貌、动态云影和风沙微粒的实现。
- [Three.js](https://threejs.org/) 提供 WebGL 渲染与动画支持，采用 MIT 许可。
- [lzma-purejs](https://github.com/cscott/lzma-purejs) 在构建时压缩游戏代码，采用 BSD 许可。
