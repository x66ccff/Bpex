# BPEX 的一发子弹

玩家扣扳机后，枪口要先响，打在护甲上的一声脆响要能穿过枪声，准星又得留出位置看清下一枪。BPEX 把这三件事分开处理。最简单的听辨题是连打六发，试试闭眼能不能判断哪一段打空了。

## 怎么听

在项目根目录构建独立的开发试听页。

```bash
node build.mjs --entry src/test/audio_test.js --out test_audio.html
```

用 Chrome 打开 `test_audio.html`，点 **开启声音**。游戏发布文件仍然只有 `index.html`。试听页复用游戏里的声音引擎，单独构建，不参与游戏加载。

1. 在「实战听辨」中先听全空和全中。再听中间三发命中，留意最后一枪有没有恢复干燥的枪口声。
2. 在「霰弹枪」中比较两颗和九颗。打头与打甲都有硬质短响，打头后面多一记短促的头盔裂响。
3. 先熟悉击倒、淘汰、灭队的节奏。再点「随机播放」，在碎甲声中判断结果。单次作答只代表这次听辨。
4. 远枪用同一副耳机比较。单声道能检查距离和遮蔽，左右定位要在立体声下另听。

## 声音从哪来

[枪声合成器](../src/audio/pressure.js) 在初始化时用压力脉冲、分频噪声、结构共振和衰减生成波形。[混音器](../src/audio/audio.js) 通过 Web Audio 预先渲染变体，开火时组合枪口、枪机、反射和抛壳。玩家第一枪与连发使用不同包络。远处枪声按距离做传播延迟与高频衰减，近身手雷把爆响、飞散物和余震分开。

枪声、弹壳、近失弹、弹着与爆炸都由代码生成。脚步、护甲扣件、部分击打与确认声仍混合已有拟音。中文对白、播报和三段配乐以 Opus 内嵌。游戏不在运行时获取网络素材。

- 在 [Impact Velocity 的单文件源码](https://github.com/kodiakthebear/impact-velocity/blob/main/index.html#L196-L216) 中，可以看到噪声、低频冲击和机械细节分层。它还用[短脉冲响应](https://github.com/kodiakthebear/impact-velocity/blob/main/index.html#L150-L157)模拟空间反射。[Zone Stalker](https://github.com/andrewvbro/zone-stalker/blob/main/index.html#L1703-L1714) 展示了怎样给噪声加上滤波和快速衰减。BPEX 使用自己的合成器和波形。
- [METU 的枪声建模研究](https://open.metu.edu.tr/handle/11511/82743)和 [PyGunShot 的说明](https://github.com/metu-sparg/pygunshot)把直达声和环境响应分开。BPEX 用射线估计正面、侧墙和顶棚的距离，决定反射何时从哪一侧返回。射线与滤波都是游戏中的近似。
- DICE 在 [Automatic Audio in Frostbite](https://media.gdcvault.com/gdc08/slides/S6159i1.pdf) 中讨论高动态范围下的声音取舍和重复感。BPEX 为不同类别分别限制同时播放的数量。击倒时短暂收住这次射击的枪机和弹壳，下一枪仍保留完整起音。

## 命中后的一瞬间

| 时机 | 反馈 |
| --- | --- |
| 触发射击的这一帧 | 射线先结算，按目标合并命中的弹丸，单独记录落点、头部和护甲状态。 |
| 随后几十毫秒 | 枪口声起音后短暂退让。金属脆响、织物撕裂和头盔裂响各有不同的节奏。霰弹用命中比例控制力度。 |
| 约 0.04 秒 | 受击肩颈短暂停在受力姿态。瞄准、行走和射速都照常更新，命中检测跟随骨骼。 |
| 约 0.1 至 0.25 秒 | 角色重心回移，枪口恢复。碎甲从中心向外散开，伤害数字在目标上方累加。 |
| 击倒和淘汰 | 击倒为低沉收束，淘汰有第二个重音，整队出局再多一个延后收尾。准星也会变色。 |

时间只描述程序里的调度和动画。实际播放还受浏览器、设备和帧率影响。

## 开镜后还能看见什么

[《Apex 英雄》Takeover 的开发说明](https://forums.ea.com/blog/apex-legends-game-info-hub-en/apex-legends%E2%84%A2-takeover-patch-notes/11885383)提到把第一人称枪口特效放在瞄准线下，减少残留烟和闪光。[机械瞄具的调整说明](https://www.ea.com/games/apex-legends/apex-legends/news/iron-sight-update)还展示了瞄具侧翼对视野的影响。它们提示了两种不同的遮挡，BPEX 分开检查。

1. 把相机和枪固定在同一帧，分别打开和关闭[枪口喷焰](../src/game/muzzle.js)。在 1152 × 648 取景、准星周围半径 30 像素的圆内，数出亮度变化超过 17 级的像素。这个阈值只用于版本对照。每枪的喷焰沿枪口方向展开，步枪和转管机枪的开镜闪光留在镜窗底部。
2. 保持同一个目标和后坐轨迹，开关整个第一人称模型，对照头肩区域的画面。霰弹枪和磁轨炮开镜时，枪托向后运动，射击方向仍由原来的弹道与后坐参数决定。
3. 子弹沿射击时的镜头方向结算。画面里的曳光等当帧手臂和枪口更新后再投射到场景，避免抬枪时曳光从手臂旁边射出。

命中还要看目标怎么失去平衡。角色在脚下、髋、肩和头部探测支撑，遇到墙时调整倒向，枪落到附近的实地。被炸飞时会保留速度，落地后再出现死亡箱。这里用[分段骨骼和局部接触约束](../src/game/tumble.js)，更容易在楼梯和边缘保持动作连续。

## 设计依据与边界

| 资料 | 对这次改动的启发 |
| --- | --- |
| Lin 等，[What Features Influence Impact Feel?](https://arxiv.org/abs/2208.06155) | 作者从评论筛选 16 款动作游戏，对照 19 项表现手段。停顿、声音一致性和镜头控制值得一起调。文中是观察性比较，因此停顿只放到受击动作上，具体时长在游戏里试。 |
| Kao，[The Effects of Juiciness in an Action RPG](https://experts.illinois.edu/en/publications/the-effects-of-juiciness-in-an-action-rpg/) | 3,018 名参与者体验不同反馈强度。中、高档在多项指标上优于无反馈和极强反馈。该研究用的是动作 RPG，射击游戏还得单独检查准星遮挡和跟枪。 |
| Halbhuber 等，[The Effects of Auditory Latency on Experienced First-Person Shooter Players](https://epub.uni-regensburg.de/53766/1/3543758.3543760.pdf) | 24 人的 FPS 实验中，较高声音延迟对熟练玩家体验影响明显。这里让枪口声与射击同帧触发。论文没有给出最佳命中提示延迟。 |
| Young 等，[Ouch! How Embodied Damage Indicators in First-Person Shooting Games Impact Gaming Experience](https://hci.cs.umanitoba.ca/assets/publication_files/2013-ACE-Young-DamageIndicators.pdf) | 研究对象是玩家自身受伤时的信息呈现。受击部位有助于理解角色状态，太靠边的标记可能被忽略。BPEX 分开呈现来袭方向、头部受击、自己碎甲和打中敌人的提示。 |

Baba 和 Ito 的[射击场实验摘要](https://doi.org/10.11371/wiieej.21.04.0_327)把主观命中感与通关用时分开测，12 人的样本没有显示更换外观或声音能显著提高成绩。Mourath 在[十位开发者访谈](https://www.diva-portal.org/smash/get/diva2%3A1971715/FULLTEXT01.pdf#page=40)里总结了动画和其他工种怎样配合，也说明了声音专业访谈不足的局限。这里把感受、准星周围的可见性和实际命中分别记录。盲评更喜欢某一版，并不能推断玩家会打得更准。

调音时把各段交火输出为相同响度的匿名样本，交给不知道实现细节的模型试听。另用相同站位与镜头检查碎甲、身体受力和准星遮挡。这些对照帮助找问题，仍需要真人长时间游玩的反馈。
