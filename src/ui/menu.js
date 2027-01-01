// Lobby, loading, pause, settings, controls, end screen & touch controls.
import { G } from '../game/state.js';
import { LEGENDS, DIFF, SQUAD_COLORS } from '../game/defs.js';
import { settings, saveSettings } from '../core/settings.js';
import { input } from '../core/input.js';
import { fmt } from './hud.js';

const TIPS = [
  '靠近箱子点按 [空格] 翻越。面对高墙按住 [空格] 向上攀爬，按 [S] 蹬离。',
  '在黄色升降索旁按 [E] 直达屋顶，再按 [空格] 可中途跳离。',
  '夺冠后回放得分最高的 5 秒。每点有效伤害计 1 分，每次击倒加 100 分。补杀不加分。',
  '白甲开局。对未倒地的敌人造成 150、450、1200 点累计伤害可进化至蓝、紫、红甲。',
  '追踪橙色空投标记，按 [E] 领取红甲、两件特装武器和便携式复活器。',
  '队友淘汰后，在开阔地长按 [H] 使用便携式复活器，引导队友重新空降。',
  '连续 5 秒没受伤，生命每秒恢复 5 点。受到任何伤害都会重新计时。',
  '疾跑时按 [C] 或 [Left Ctrl] 可发动滑铲，空中再按 [Space] 可触发二段跳。',
  '单击鼠标中键标记落点，双击报敌，长按中键呼出四向战术指令轮盘。',
  '每造成 4 点有效伤害回 1 点甲，击倒再回 30 点。补杀和直接淘汰没有额外奖励。',
  '按 [3] 收起武器可提升 16% 移动速度，跑圈与拉扯更从容。',
  '长按 [E] 救援队友，受到攻击仍可继续。全队倒地即淘汰。',
  '对倒地敌人按住 [E] 6 秒，处决成功可回满生命和护甲。敌方攻击会打断处决，信号圈伤害不会。',
  '淘汰后按 [E] 切换观战。队友能从空投取得复活器，带你重返战场。',
  '踩上蓝色发光弹射板可直接跃上建筑屋顶，抢占高点视野。',
];
const KEYS = [
  ['W A S D', '移动 / 滑翔转向'], ['Shift', '疾跑'],
  ['Space', '跳跃 / 二段跳 / 靠墙攀爬'], ['C / Ctrl', '蹲伏 / 疾跑中滑铲'],
  ['左键', '开火 / 投掷手雷'], ['右键 / F', '开镜瞄准 (默认单击切换)'],
  ['1 / 2 / 滚轮', '切换主副武器'], ['3', '收起武器 (+16%移速)'],
  ['R', '装填弹药'], ['B', '切换 AR 单发/全自动'],
  ['G', '装备或收起手雷 · 按住保留'], ['V', '近战挥拳 · 击飞对手'],
  ['Q / Z', '战术技能 / 绝招'],
  ['E', '跳伞 / 开箱 / 升降索 / 切换观战'], ['中键 (长按)', '标记 / 战术指令轮盘'],
  ['长按 E', '救援队友 / 处决敌人'], ['长按 H', '使用空投复活器'],
  ['M / Tab', '战术地图 / 背包'], ['N / Esc', '检视武器 / 暂停'],
];

export class UI {
  constructor(root, cb) {
    this.root = root; this.cb = cb;
    this.build();
    this.bind();
    this.sync();
  }
  build() {
    this.root.innerHTML = `
<section id="loading" class="loading">
  <div id="brief"><i></i><span>▲　北</span></div>
  <div class="lt">BPEX <b>//</b> 赤砂峡谷</div>
  <div class="ls">FRONTIER LEAGUE · SECTOR 07 · RED SAND CANYON</div>
  <div id="status"></div><div class="bar"><i id="lbar"></i></div>
  <div class="tip"><b>TIP</b><span id="ltip">${TIPS[0]}</span></div>
</section>

<section id="menu" hidden>
  <header class="topbar">
    <div class="logo">
      <svg viewBox="0 0 48 36"><path d="M0 5h13l11 20L35 5h13L28 35h-8zM15 1h18l-4 7h-3l-2 8-2-8h-3z"/></svg>
      <div>BPEX<small>FRONTIER LEAGUE</small></div>
    </div>
    <nav class="tabs">
      <button class="tab on" data-tab="play">大厅</button>
      <button class="tab" data-open="controls">操作指南</button>
      <button class="tab" data-open="settings">设置</button>
    </nav>
    <div class="tools">
      <div class="player-card"><i>07</i><div>先锋队员<small id="pc-sub">BEST 0 KILLS</small></div></div>
      <button class="icon" id="btn-audio" title="音效开关"><svg id="ico-audio" viewBox="0 0 24 24"><path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 4q7 8 0 16"/></svg></button>
      <button class="icon" data-open="settings" title="设置"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
      <button class="icon" id="btn-fs" title="全屏"><svg viewBox="0 0 24 24"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6"/></svg></button>
    </div>
  </header>

  <div class="legend-title">
    <div class="k">LEGEND // 英雄档案</div>
    <h1 id="lt-name">岚锋</h1>
    <div class="en" id="lt-en" style="color:#ff762c">GALE · ASSAULT</div>
    <p id="lt-lore"></p>
  </div>

  <div class="legends">
    <div class="k">SELECT LEGEND // 选择英雄</div>
    <div id="lcards"></div>
    <div class="abilities" id="labilities"></div>
  </div>

  <div class="lobby-left">
    <div class="mode">
      <div class="k">BATTLE ROYALE // 大逃杀</div>
      <div class="v">三人小队 · 60 人空降</div>
      <div class="row">
        <span>20 支小队</span><span>·</span><span>赤砂峡谷</span>
        <div class="diff" id="diff-seg"></div>
      </div>
    </div>
    <button class="ready" id="start">
      <div>开始对局<small>PLAY · READY UP</small></div>
      <svg viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
    </button>
    <div class="sub-actions">
      <button data-open="controls">操作说明</button>
      <button data-open="settings">画质与灵敏度</button>
    </div>
  </div>

  <button id="track" class="track" title="大厅配乐">
    <i><b></b><b></b><b></b><b></b></i><span id="track-name">点击开启大厅音乐</span>
  </button>
  <div class="map-tag">SECTOR 07 · 中央中继站<b>RED SAND CANYON</b></div>
  <div class="stats-strip" id="stats-strip"></div>
</section>

<section id="pause" class="overlay" hidden>
  <div class="dialog">
    <div class="head"><div><div class="strap">BPEX // PAUSED</div><h2>对局暂停</h2></div></div>
    <div class="menu-list">
      <button class="primary" id="resume">继续对局<span>ESC</span></button>
      <button data-open="controls">操作说明<span>→</span></button>
      <button data-open="settings">游戏设置<span>→</span></button>
      <button data-home>返回大厅<span>→</span></button>
    </div>
  </div>
</section>

<section id="dialog" class="overlay" hidden>
  <div class="dialog">
    <div class="head">
      <div><div class="strap" id="dstrap">SYSTEM</div><h2 id="dtitle">设置</h2></div>
      <button class="icon" id="dclose" aria-label="关闭"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M5 19 19 5"/></svg></button>
    </div>
    <div id="d-settings">
      <div class="set-row"><span>对手难度</span><div class="seg" id="s-diff"></div></div>
      <div class="set-row"><span>渲染精度</span><div class="seg" id="s-qual"></div></div>
      <div class="set-row"><span>开镜方式</span><div class="seg" id="s-ads"></div></div>
      <div class="set-row"><span>视场角 (FOV)</span><output id="o-fov"></output><input id="i-fov" type="range" min="70" max="110" step="2"></div>
      <div class="set-row"><span>鼠标灵敏度</span><output id="o-sens"></output><input id="i-sens" type="range" min="0.2" max="2.6" step="0.05"></div>
      <div class="set-row"><span>主音量</span><output id="o-vol"></output><input id="i-vol" type="range" min="0" max="1" step="0.05"></div>
      <div class="set-row"><span>音乐</span><output id="o-music"></output><input id="i-music" type="range" min="0" max="1" step=".05"></div>
      <p class="note">对手难度在下一局生效，画质、视场角、灵敏度与音量即时生效。</p>
    </div>
    <div id="d-controls" hidden>
      <div class="keys">${KEYS.map(([k, v]) => `<div class="key"><kbd>${k}</kbd><span>${v}</span></div>`).join('')}</div>
      <p class="note">全队倒地即淘汰。长按 E 救援队友，松开取消。5 秒未受伤自动回血，对敌造成伤害的 25% 转为护甲，击倒再回 30 点。处决需 6 秒，遭到攻击会中断，成功则回满生命和护甲。</p>
    </div>
  </div>
</section>

<section id="victory" hidden>
  <div class="laurel"><small>BPEX   /   CHAMPIONS</small><b>冠军小队</b></div>
  <div id="podium"></div>
  <button id="skip"><kbd>Enter ↵</kbd> 查看战报</button><div class="time"></div>
</section>
<section id="end" hidden>
  <div class="end" id="end-box">
    <div class="strap"><b>BPEX　/　小队战报</b><span id="e-arena"></span></div>
    <div class="summary">
      <div class="place" id="e-place"></div>
      <div class="verdict"><h2 id="e-title"></h2><p id="e-sub"></p></div>
      <div class="clock">对局时长<b id="e-time"></b></div>
    </div>
    <div class="grid" id="e-grid"></div>
    <div class="squad" id="e-squad"></div>
    <div class="btns">
      <button class="primary" id="restart">再来一局</button>
      <button id="easier" hidden></button>
      <button data-home>返回大厅</button>
    </div>
  </div>
</section>

<section id="touch" hidden><div id="stick"><i></i></div></section>`;
    this.el = (id) => this.root.querySelector('#' + id);
    // legend cards
    this.el('lcards').innerHTML = LEGENDS.map((L, i) => `
      <button class="lcard" data-leg="${i}" style="--c:${L.color}">
        <div class="glyph"><svg viewBox="0 0 40 40"><path d="${[
          'M4 9h12l5 9 4-7h10L20 35l-3-6 6-10-3 3-4-7H8ZM4 19h9l3 5H8Z',
          'M2 8l18 8 18-8-5 16-13 10L7 24Zm8 8 3 7 5 2-2-6Zm20 0-6 3-2 6 5-2Z',
          'M16 5h8v9h12l-4 7h-8v10l-4 5-4-5V21H8l-4-7h12zM3 24h10v6H9zm34 0-6 6h-4v-6z'
        ][i]}"/></svg></div>
        <div><b>${L.name}</b><small>${L.en} · ${L.role}</small></div>
      </button>`).join('');
    // diff segments
    const dhtml = DIFF.names.map((n, i) => `<button data-diff="${i}">${n}</button>`).join('');
    this.el('diff-seg').innerHTML = dhtml;
    this.el('s-diff').innerHTML = dhtml;
    this.el('s-qual').innerHTML = [['0.7', '流畅'], ['1', '标准'], ['1.4', '精细']].map(([v, n]) => `<button data-qual="${v}">${n}</button>`).join('');
    this.el('s-ads').innerHTML = [['0', '单击切换'], ['1', '按住开镜']].map(([v, n]) => `<button data-ads="${v}">${n}</button>`).join('');
    this.buildTouch();
  }
  bind() {
    const click = (s, fn) => this.root.querySelectorAll(s).forEach((b) => b.addEventListener('click', () => { G.A?.init(); G.A?.uiClick(); fn(b); }));
    click('[data-leg]', (b) => { settings.hero = +b.dataset.leg; saveSettings(); this.cb.onLegend(settings.hero); this.sync(); });
    click('[data-diff]', (b) => { if (G.mode === 'paused') return; settings.difficulty = +b.dataset.diff; settings.levelChosen = true; saveSettings(); this.sync(); });
    click('[data-qual]', (b) => { settings.quality = +b.dataset.qual; saveSettings(); this.cb.onQuality(); this.sync(); });
    click('[data-ads]', (b) => { settings.adsHold = b.dataset.ads === '1'; saveSettings(); this.sync(); });
    click('[data-open]', (b) => this.openDialog(b.dataset.open));
    click('[data-home]', () => this.cb.onHome());
    this.root.addEventListener('pointerover',e=>{
      const b=e.target.closest('button');
      if (b && !b.contains(e.relatedTarget)) G.A?.uiHover();
    });
    this.el('easier').onclick = () => {
      if (this.el('easier').hidden || G.difficulty < 1) return;
      settings.difficulty = G.difficulty - 1; settings.levelChosen = true;
      saveSettings(); this.sync(); this.el('restart').click();
    };
    this.el('skip').onclick=()=>this.cb.onSkip();
    this.el('start').onclick = this.el('restart').onclick = () => { G.A?.init(); G.A?.uiSelect(); this.cb.onStart(); };
    this.el('resume').onclick = () => { G.A?.uiClick(); this.cb.onResume(); };
    this.el('dclose').onclick = () => this.closeDialog();
    this.el('dialog').onclick = (e) => { if (e.target === this.el('dialog')) this.closeDialog(); };
    this.el('btn-audio').onclick = () => { G.A?.init(); settings.sound = !settings.sound; if (settings.sound && !settings.volume) settings.volume = 0.6; saveSettings(); this.cb.onAudio(); this.sync(); };
    this.el('btn-fs').onclick = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else document.documentElement.requestFullscreen().catch(() => {}); };
    this.el('i-sens').oninput = (e) => { settings.sensitivity = +e.target.value; saveSettings(); this.sync(); };
    this.el('i-fov').oninput = (e) => { settings.fov = +e.target.value; saveSettings(); this.sync(); };
    this.el('i-music').oninput=e=>{settings.music=+e.target.value;saveSettings();this.sync()};
    this.el('track').onclick=()=>{
      const blocked=this.el('track').dataset.active!=='1';
      if(blocked){
        settings.sound=true;settings.volume||=.6;
        if(!(settings.music>0))settings.music=.75;
        G.A?.init();this.cb.onAudio();
      }else settings.music=0;
      saveSettings();this.sync();
    };
    this.el('i-vol').oninput = (e) => { settings.volume = +e.target.value; settings.sound = settings.volume > 0; saveSettings(); this.cb.onAudio(); this.sync(); };
  }
  sync() {
    const L = LEGENDS[settings.hero | 0] || LEGENDS[0];
    this.el('menu').style.setProperty('--hero', L.color);
    this.el('lt-name').textContent = L.name;
    this.el('lt-en').textContent = `${L.en} · ${L.roleEn} · ${L.role}`;
    this.el('lt-en').style.color = L.color;
    this.el('lt-lore').textContent = L.lore;
    this.root.querySelectorAll('[data-leg]').forEach((b) => b.classList.toggle('on', +b.dataset.leg === (settings.hero | 0)));
    this.el('labilities').style.setProperty('--c', L.color);
    this.el('labilities').innerHTML = `
      <div class="ab"><kbd>Q</kbd><div><b>${L.q.name}<em>${L.q.cd}s</em></b><span>${L.q.desc}</span></div></div>
      <div class="ab"><kbd>Z</kbd><div><b>${L.z.name}<em>${L.z.cd}s</em></b><span>${L.z.desc}</span></div></div>`;
    this.root.querySelectorAll('[data-diff]').forEach((b) => b.classList.toggle('on', +b.dataset.diff === settings.difficulty));
    this.root.querySelectorAll('[data-qual]').forEach((b) => b.classList.toggle('on', Math.abs(+b.dataset.qual - settings.quality) < 0.05));
    this.root.querySelectorAll('[data-ads]').forEach((b) => b.classList.toggle('on', (b.dataset.ads === '1') === !!settings.adsHold));
    this.el('i-sens').value = settings.sensitivity; this.el('o-sens').textContent = settings.sensitivity.toFixed(2);
    this.el('i-fov').value = settings.fov || 90; this.el('o-fov').textContent = `${settings.fov || 90}°`;
    this.trackInfo();
    this.el('i-music').value=settings.music;this.el('o-music').textContent=Math.round(100*settings.music)+'%';
    this.el('i-vol').value = settings.sound ? settings.volume : 0; this.el('o-vol').textContent = `${Math.round((settings.sound ? settings.volume : 0) * 100)}%`;
    this.el('ico-audio').innerHTML = settings.sound && settings.volume > 0 ? '<path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 4q7 8 0 16"/>' : '<path d="M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6"/>';
    this.el('pc-sub').textContent = `BEST ${settings.best || 0} KILLS · ${settings.wins || 0} WINS`;
    this.el('stats-strip').innerHTML = `
      <div><small>WINS / 获胜</small><b>${settings.wins || 0}</b></div>
      <div><small>BEST / 最高淘汰</small><b>${settings.best || 0}</b></div>
      <div><small>MATCHES / 场次</small><b>${settings.matches || 0}</b></div>`;
  }
  setProgress(p, msg) {
    this.el('lbar').style.width = `${Math.round(p * 100)}%`;
    if (msg) this.el('status').textContent=msg;
  }
  trackInfo(){
    const on=G.A?.ctx?.state==='running'&&settings.sound&&settings.volume>0&&settings.music>0;
    this.el('track').dataset.active=on?'1':'0';
    this.el('track-name').textContent=on?'赤砂暮色   /   大厅音乐':'点击开启大厅音乐';
    this.el('track').title=on?'关闭音乐':'开启大厅音乐';
  }
  setMode(mode) {
    this.el('loading').hidden = mode !== 'boot' && mode !== 'loading';
    this.el('menu').hidden = mode !== 'menu';
    this.el('pause').hidden = mode !== 'paused';
    this.el('victory').hidden=mode!=='victory';
    this.el('end').hidden = mode !== 'end';
    this.el('touch').hidden = !input.touch || mode !== 'play';
    if (mode !== 'paused' && mode !== 'menu') this.closeDialog();
    if(mode==='loading'){
      this.el('ltip').textContent=TIPS[Math.random()*TIPS.length|0];
      const map=G.HUD.mapImg;
      if(map&&!map.parentNode)this.el('brief').appendChild(map);
    }
    if (mode === 'menu') this.sync();
  }
  openDialog(kind) {
    this.el('dstrap').textContent = kind === 'controls' ? 'BPEX // CONTROLS' : 'BPEX // SETTINGS';
    this.el('dtitle').textContent = kind === 'controls' ? '操作说明' : '游戏设置';
    this.el('d-settings').hidden = kind !== 'settings';
    this.el('d-controls').hidden = kind !== 'controls';
    this.el('dialog').hidden = false;
  }
  closeDialog() { this.el('dialog').hidden = true; }
  isDialogOpen() { return !this.el('dialog').hidden; }
  showEnd({win,rank,killer,kills,knocks,damage,time,squad,squadKiller}) {
    const lower = this.el('easier');
    lower.hidden = win || G.difficulty <= 0;
    if (!lower.hidden) lower.textContent = '改用' + DIFF.names[G.difficulty - 1] + '再试';
    this.el('restart').textContent = '再战 · ' + DIFF.names[G.difficulty];
    const b = this.el('end-box'); b.classList.toggle('win', win);
    this.el('e-place').innerHTML = `#${rank}<small>/20</small>`;
    this.el('e-title').textContent=win?'冠军小队':rank<=3?'决赛圈惜败':'小队已淘汰';
    const reason=squadKiller&&squadKiller!==killer?'对手 '+squadKiller+' 淘汰了最后一名队员':killer?'淘汰者　'+killer:'小队未能逃出信号圈';
    this.el('e-sub').textContent=win?'你的小队在赤砂峡谷战至最后。':reason;
    this.el('e-time').textContent=fmt(time);
    this.el('e-arena').textContent='赤砂峡谷　/　三人小队　/　'+DIFF.names[G.difficulty];
    const sum=k=>squad.reduce((n,u)=>n+(u[k]||0),0);
    this.el('e-grid').innerHTML=[
      ['个人淘汰',kills],['个人伤害',Math.round(damage)],['小队淘汰',sum('kills')],['小队伤害',Math.round(sum('damage'))],['个人最高淘汰',settings.best]
    ].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('');
    this.el('podium').innerHTML=squad.map((u,i)=>
      '<div style="--c:'+SQUAD_COLORS[i]+'"><b>'+u.name+'</b><span>'+u.kills+' 淘汰　/　'+Math.round(u.damage)+' 伤害</span></div>').join('');
    const fields=['kills','knocks','damage','revives','finishes'];
    const record=fields.map(k=>Math.max(0,...squad.map(u=>Math.round(u[k]||0))));
    const headers=[record.some(Boolean)?'队员 <i>◆ 单项队内最高</i>':'队员','淘汰','击倒','伤害','救援','处决'];
    const el=this.el('e-squad');
    el.innerHTML='<div class="keysRow">'+headers.map(x=>'<span>'+x+'</span>').join('')+'</div>'+
      squad.map((u,i)=>{
        const face=G.HUD.faces[u.legend].toDataURL('image/jpeg',.93);
        const who='<div class="name"><img alt="" src="'+face+'"><b>'+u.name+'<small>'+(i?'队友':'你')+'</small></b></div>';
        const values=fields.map((k,j)=>{
          const val=Math.round(u[k]||0);
          return '<span class="'+(val&&val===record[j]?'top':'')+'">'+val+'</span>';
        }).join('');
        return '<div style="--c:'+SQUAD_COLORS[i]+';animation-delay:'+(.07+i*.061)+'s">'+who+values+'</div>';
      }).join('');
  }
  buildTouch() {
    if (!input.touch) return;
    const t = this.el('touch'), stick = this.el('stick'), knob = stick.querySelector('i');
    let sid = null, lid = null, lx = 0, ly = 0;
    stick.addEventListener('touchstart', (e) => { sid = e.changedTouches[0].identifier; });
    addEventListener('touchmove', (e) => {
      for (const tc of e.changedTouches) {
        if (tc.identifier === sid) {
          const r = stick.getBoundingClientRect();
          const dx = tc.clientX - (r.left + r.width / 2), dy = tc.clientY - (r.top + r.height / 2);
          const d = Math.hypot(dx, dy), m = 42, k = Math.min(1, d / m);
          input.stick.x = d > 2 ? (dx / d) * k : 0; input.stick.y = d > 2 ? (dy / d) * k : 0;
          knob.style.transform = `translate(${input.stick.x * 32}px,${input.stick.y * 32}px)`;
        } else if (tc.identifier === lid) {
          input.touchLook.dx += tc.clientX - lx; input.touchLook.dy += tc.clientY - ly; lx = tc.clientX; ly = tc.clientY;
        }
      }
    }, { passive: true });
    for (const event of ['touchend', 'touchcancel']) addEventListener(event, (e) => {
      for (const tc of e.changedTouches) {
        if (tc.identifier === sid) { sid = null; input.stick.x = input.stick.y = 0; knob.style.transform = ''; }
        if (tc.identifier === lid) lid = null;
      }
    });
    document.getElementById('view').addEventListener('touchstart', (e) => {
      for (const tc of e.changedTouches) if (tc.clientX > innerWidth * 0.4 && lid === null) { lid = tc.identifier; lx = tc.clientX; ly = tc.clientY; }
    }, { passive: true });
    const btns = [
      ['开火', 'Mouseleft', 'right:36px;bottom:92px;width:76px;height:76px'], ['瞄准', 'Mouseright', 'right:134px;bottom:146px'],
      ['跳跃', 'Space', 'right:14px;bottom:186px'], ['滑铲', 'KeyC', 'right:126px;bottom:76px'],
      ['换弹', 'KeyR', 'right:74px;bottom:192px'], ['切枪', 'Digit2', 'right:196px;bottom:84px'],
      ['交互', 'KeyE', 'right:196px;bottom:148px'], ['Q', 'KeyQ', 'left:30%;bottom:80px'],
      ['Z', 'KeyZ', 'left:44%;bottom:80px'], ['手雷', 'KeyG', 'left:58%;bottom:80px'],
      ['地图', 'KeyM', 'top:64px;right:64px;width:40px;height:40px'], ['Ⅱ', 'Escape', 'top:64px;right:14px;width:40px;height:40px'],
    ];
    for (const [label, code, css] of btns) {
      const b = document.createElement('button'); b.textContent = label; b.style.cssText = css;
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (code === 'Mouseleft') { input.mouse.left = true; input.pressed.add('Mouseleft'); }
        else if (code === 'Mouseright') { input.mouse.right = true; input.pressed.add('Mouseright'); }
        else if (code === 'Digit2') { input.pressed.add(G.player?.gun === 0 ? 'Digit2' : 'Digit1'); }
        else { input.held.add(code); input.pressed.add(code); input.onKey?.(code, true); }
      });
      for (const event of ['touchend','touchcancel']) b.addEventListener(event, () => {
        if (code === 'Mouseleft') { input.mouse.left = false; input.released.add('Mouseleft'); }
        else if (code === 'Mouseright') { input.mouse.right = false; input.released.add(code); }
        else if (code !== 'Digit2') { input.held.delete(code); input.released.add(code); }
      });
      t.appendChild(b);
    }
  }
}
