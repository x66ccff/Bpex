// Static game definitions: legends, weapons, healing items, ring phases, names, colors.
export const LEGENDS = [
  { name: '岚锋', en: 'GALE', role: '突击', roleEn: 'ASSAULT', color: '#ff762c', hex: 0xff762c,
    q: { name: '矢量突进', desc: '沿移动方向高速冲刺约 6 米', cd: 7 },
    z: { name: '极速领域', desc: '全队提速 12 秒，期间突进冷却缩短至 2 秒', cd: 52 },
    lore: '前边境赛车手，信奉速度即正义。' },
  { name: '夜枭', en: 'NIGHTJAR', role: '侦察', roleEn: 'RECON', color: '#55def2', hex: 0x55def2,
    q: { name: '声呐探测', desc: '透视 55 米内的敌人，持续 5 秒', cd: 14 },
    z: { name: '天眼追踪', desc: '全图追踪所有敌人位置 16 秒', cd: 63 },
    lore: '退役侦察兵，峡谷里没有她看不见的东西。' },
  { name: '白鹭', en: 'EGRET', role: '支援', roleEn: 'SUPPORT', color: '#8ef6bb', hex: 0x8ef6bb,
    q: { name: '修复脉冲', desc: '为 22 米内的队友立即修复 45 点护盾', cd: 15 },
    z: { name: '生命链接', desc: '立即扶起倒地队友，全队持续恢复 10 秒', cd: 68 },
    lore: '战地医师，从不放弃任何一名队友。' },
];

export const WEAPONS = [
  { name: '疾隼', id: 'AR-30', type: '突击步枪', cap: 30, delay: 0.087, reload: 1.63, dmg: 19, spread: 0.013, ads: 0.0022, pellets: 1, color: '#70ebff', head: 1.72, auto: true,
    recoil: { v: 0.0062, h: 0.0024, pattern: [0, 0.3, 0.55, 0.4, -0.2, -0.6, -0.35, 0.2, 0.6, 0.3], recover: 6 }, range: 160, ammo: '轻型' },
  { name: '碎岩', id: 'SG-08', type: '霰弹枪', cap: 8, delay: 0.76, reload: 2.06, dmg: 15, spread: 0.066, ads: 0.048, pellets: 9, color: '#ffb25c', head: 1.72, auto: true,
    recoil: { v: 0.049, h: 0.008, pattern: [0], recover: 5 }, range: 60, ammo: '霰弹' },
];

// Two feed systems from an orbital crate, using the rifle and pump controls.
export const ORDNANCE = [
  {...WEAPONS[0],name:'熔芯',id:'VX-42',type:'转管机枪',cap:100,delay:.068,reload:2.04,dmg:24,
    spread:.017,ads:.00183,color:'#ff6a43',head:1.54,ammo:'穿甲',
    recoil:{...WEAPONS[0].recoil,v:.0055,h:.0021,recover:6.8}},
  {...WEAPONS[1],name:'断层',id:'PX-08',type:'磁轨重炮',cap:100,reload:1.77,delay:.855,dmg:110,pellets:1,
    spread:.008,ads:.00047,color:'#ffc369',head:2.11,ammo:'钨芯',range:245,
    recoil:{...WEAPONS[1].recoil,v:.059,h:.006}},
  {...WEAPONS[1],name:'震岳',id:'GL-60',type:'榴弹炮',cap:1,delay:1.34,dmg:125,pellets:0,loose:true,
    color:'#ffb54f',ammo:'高爆',range:86,recoil:{...WEAPONS[1].recoil,v:.082,h:.008}},
  {...WEAPONS[1],name:'赤霄',id:'LS-12',type:'激光重剑',cap:1,delay:.721,dmg:200,pellets:0,loose:true,
    color:'#ff434b',ammo:'光刃',range:2.64,recoil:{...WEAPONS[1].recoil,v:0,h:0}},
];
export const equipped=(p,i=p.gun)=>p.ordnance?ORDNANCE[i?(p.kit||1):0]:WEAPONS[i];

export const MEDS = [
  { key: 'cells', name: '小电', full: '护盾电池', time: 1.3, hp: 0, sh: 25, color: '#38c8ff' },
  { key: 'batteries', name: '大电', full: '大型护盾电池', time: 2.2, hp: 0, sh: 125, color: '#2b8cff' },
  { key: 'syringes', name: '小血', full: '注射器', time: 1.5, hp: 25, sh: 0, color: '#5eff8a' },
  { key: 'medkits', name: '大血', full: '医疗箱', time: 2.4, hp: 100, sh: 0, color: '#22d86a' },
  { key: 'phoenix', name: '凤凰', full: '凤凰治疗包', time: 3.2, hp: 100, sh: 125, color: '#c47dff' },
];

// [targetRadius, waitSec, closeSec], dps index by phase
export const RING = [[111, 44, 42], [63, 28, 37], [29, 21, 25], [10, 14, 23], [0, 10, 19]];
export const RING_DPS = [3, 5, 8, 12, 17, 26];

export const ENEMY_NAMES = ['猎鸦', '蜂鸟', '刃火', '沙狐', '逆流', '极点', '火棘', '赤鲸', '彗尾', '水银', '响尾蛇'];
export const PING_KINDS = ['前往', '集火', '跟随', '固守'];
export const PING_RADIO = ['收到，分路前进。', '收到，集中火力。', '收到，回到你身边。', '收到，占住两翼。'];
export const SQUAD_COLORS = ['#fbc55f', '#63edff', '#a8ed75'];

// shield tiers (Bpex colors)
export const TIERS = [
  { max: 0, color: '#ffffff' },
  { max: 50, color: '#e8e8e8', name: '白色' },
  { max: 75, color: '#3fa9ff', name: '蓝色' },
  { max: 100, color: '#b14cff', name: '紫色' },
  { max: 125, color: '#ff3b3b', name: '红色' },
];
export function tierOf(max) { return max >= 125 ? 4 : max >= 100 ? 3 : max >= 75 ? 2 : max > 0 ? 1 : 0; }

// Cumulative damage to standing opponents. Extra damage carries into the next shield.
export const EVO = [0, 0, 150, 450, 1200];
export const DIFF = {
  names: ['休闲', '标准', '精英', '噩梦'],
  hitVsPlayer: [0.15, 0.26, 0.4, 0.53],
  dmgVsPlayer: [7, 9, 12, 14],
};
