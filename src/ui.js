// DOM-side presentation: HUD, dialogue panel, journal, documents, keypad.
import { ITEMS, CLUES, DOCS, STAT_NAMES, BACKGROUNDS, LEVELS } from './story.js';
import { checkChance } from './util.js';

const $ = (id) => document.getElementById(id);
// Line-engraved icons for the belongings, each in a thin gilt ring.
const ICONS = {
  invitation: '<rect x="11" y="15" width="26" height="18" rx="1"/><rect x="13.5" y="17.5" width="21" height="13" class="ring"/><path d="M17 24 Q24 18.5 31 24 Q24 29.5 17 24 Z"/><circle class="solid" cx="24" cy="24" r="1.8"/>',
  letter: '<rect x="10" y="15" width="28" height="19" rx="1"/><path d="M10 15.5 L24 26 L38 15.5"/><circle class="seal" cx="24" cy="26" r="3.2"/>',
  rules_card: '<rect x="14" y="10" width="20" height="28" rx="1"/><rect x="16" y="12" width="16" height="24" class="ring"/><path d="M19 18 h10 M19 22 h10 M19 26 h7 M19 30 h9"/>',
  hairpin: '<path d="M15 34 L33 14"/><path d="M17 36 L35 16"/><path d="M33 14 C36 11 39 13 35 16"/><circle class="solid" cx="15.5" cy="35.5" r="1.6"/>',
  missive: '<path d="M12 17 L30 13 L36 31 L18 35 Z"/><path d="M21 15 L27 33" class="ring"/><circle class="seal" cx="27" cy="23" r="2.6"/>',
  baron_note: '<path d="M14 11 H29 L34 16 V37 H14 Z"/><path d="M29 11 V16 H34"/><path d="M18 21 h12 M18 25 h12 M18 29 h8"/>',
  ledger: '<rect x="13" y="11" width="22" height="27" rx="1.5"/><path d="M16 11 V38"/><path d="M13 16 h3 M13 22 h3 M13 28 h3 M13 34 h3"/><path d="M21 18 L24 15 L27 18 L24 21 Z" class="ring"/>',
  obsidian_key: '<path d="M14 24 Q19 18 24 24 Q19 30 14 24 Z"/><circle class="solid" cx="19" cy="24" r="1.4"/><path d="M24 24 H37 M33 24 V28 M37 24 V29"/>',
  notebook: '<rect x="15" y="12" width="18" height="25" rx="1"/><path d="M15 12 l2 2 l-2 2 l2 2 l-2 2 l2 2 l-2 2 l2 2 l-2 2 l2 2 l-2 2 l2 2"/><path d="M21 19 h8 M21 23 h8 M21 27 h6"/>',
};
const itemIcon = (id) => `<svg class="icon" viewBox="0 0 48 48" aria-hidden="true"><circle class="ring" cx="24" cy="24" r="22.5"/>${ICONS[id] || '<circle cx="24" cy="24" r="6"/>'}</svg>`;
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export class UI {
  constructor(game) {
    this.game = game;
    this.toastEls = [];
    this.barkTimer = 0;
    this.locTimer = 0;
    this.eyeEls = [];
    this.journalTab = 'objectives';
    this.dlgOptions = [];

    document.querySelectorAll('#journal .tab[data-tab]').forEach((b) => {
      b.addEventListener('click', () => this.renderJournal(b.dataset.tab));
    });
    $('btn-journal-close').addEventListener('click', () => game.closeOverlay());
    $('btn-doc-close').addEventListener('click', () => game.closeOverlay());
  }

  show(id, on = true) { $(id).classList.toggle('active', on); }
  isShown(id) { return $(id).classList.contains('active'); }

  // ---------------------------------------------------------------- HUD

  setObjective(text) {
    const el = $('objective-text');
    if (el.textContent === text) return;
    $('objective').style.opacity = 0;
    setTimeout(() => {
      el.textContent = text;
      $('objective').style.opacity = 1;
    }, 400);
  }

  showLocation(name, sub) {
    $('location-name').textContent = name;
    $('location-sub').textContent = sub || '';
    $('location').classList.add('show');
    this.locTimer = 3.2;
  }

  setSuspicion(v, warnings) {
    const p = Math.max(0, Math.min(100, v)) / 100;
    $('susp-fill').style.width = p * 100 + '%';
    const open = 0.15 + p * 0.85;
    $('lid-top').setAttribute('transform', `translate(0 ${-open * 30})`);
    $('lid-bot').setAttribute('transform', `translate(0 ${open * 30})`);
    const label = v < 25 ? 'Unnoticed' : v < 50 ? 'Observed' : v < 75 ? 'Suspected' : 'Exposed';
    $('susp-label').textContent = label;
    $('suspicion').classList.toggle('danger', v >= 50);
    $('warnings').textContent = warnings > 0 ? 'The Masque will forgive one mistake.' : 'There will be no more forgiveness.';
  }

  setPrompt(text) {
    const el = $('prompt');
    if (text) {
      if (this._prompt !== text) {
        el.innerHTML = '<kbd>E</kbd>' + esc(text);
        this._prompt = text;
      }
      el.classList.add('show');
    } else {
      el.classList.remove('show');
      this._prompt = null;
    }
  }

  toast(title, text, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML = `<span class="t">${esc(title)}</span>${esc(text || '')}`;
    $('toasts').appendChild(el);
    setTimeout(() => el.classList.add('fade'), 5200);
    setTimeout(() => el.remove(), 6000);
    const all = $('toasts').children;
    if (all.length > 5) all[0].remove();
  }

  bark(speaker, text, dur = 3.5) {
    // held back while a conversation is on screen, shown when it closes
    if (this.isShown('dialogue')) { this.pendingBark = [speaker, text, dur]; return; }
    $('bark').innerHTML = (speaker ? `<b>${esc(speaker)}</b>` : '') + esc(text);
    $('bark').classList.add('show');
    this.barkTimer = dur;
    // a long passage would run up under the interaction prompt: lift it clear
    $('prompt').style.bottom = `calc(13% + ${$('bark').offsetHeight + 14}px)`;
  }

  hideBark() {
    $('bark').classList.remove('show');
    $('prompt').style.bottom = '';
    this.barkTimer = 0;
  }

  clickHint(on) { $('click-hint').classList.toggle('show', on); }

  tick(dt) {
    if (this.pendingBark && !this.isShown('dialogue')) {
      const [speaker, text, dur] = this.pendingBark;
      this.pendingBark = null;
      this.bark(speaker, text, dur);
    }
    if (this.barkTimer > 0) {
      this.barkTimer -= dt;
      if (this.barkTimer <= 0) this.hideBark();
    }
    if (this.locTimer > 0) {
      this.locTimer -= dt;
      if (this.locTimer <= 0) $('location').classList.remove('show');
    }
  }

  // Sentinel awareness eyes, positioned over their heads.
  updateEyes(list) {
    while (this.eyeEls.length < list.length) {
      const d = document.createElement('div');
      d.className = 'seye';
      d.innerHTML = '<svg viewBox="0 0 100 60"><path d="M4 30 Q50 -8 96 30 Q50 68 4 30 Z"/><circle cx="50" cy="30" r="12"/></svg>';
      $('eyes').appendChild(d);
      this.eyeEls.push(d);
    }
    this.eyeEls.forEach((el, i) => {
      const e = list[i];
      if (!e) {
        el.style.opacity = 0;
        return;
      }
      el.style.left = e.x + 'px';
      el.style.top = e.y + 'px';
      el.style.opacity = 0.25 + e.level * 0.75;
      el.style.transform = `scale(${0.7 + e.level * 0.5})`;
      el.classList.toggle('hot', e.level >= 0.95);
    });
  }

  // ----------------------------------------------------------- dialogue

  showDialogue(speaker, text, options, stats, onPick) {
    // a narration line still on screen would sit under the conversation
    this.hideBark();
    // and so would the name of the room
    $('location').classList.remove('show');
    this.locTimer = 0;
    $('dlg-speaker').textContent = speaker;
    $('dlg-text').textContent = text;
    const ol = $('dlg-options');
    ol.innerHTML = '';
    this.dlgOptions = options;
    this.dlgPick = onPick;
    options.forEach((o, i) => {
      const li = document.createElement('li');
      let chk = '';
      if (o.check) {
        const [name] = STAT_NAMES[o.check.stat];
        const pct = Math.round(checkChance(stats[o.check.stat], o.check.dc) * 100);
        chk = `<span class="chk">[${name} ${pct}%]</span>`;
      }
      li.innerHTML = `<span class="n">${i + 1}</span>${chk}${esc(o.text)}`;
      li.addEventListener('click', () => onPick(o));
      li.addEventListener('mouseenter', () => this.highlight(i));
      ol.appendChild(li);
    });
    this.hl = -1;
    this.show('dialogue');
  }

  highlight(i) {
    const lis = $('dlg-options').children;
    for (let k = 0; k < lis.length; k++) lis[k].classList.toggle('hl', k === i);
    this.hl = i;
  }

  setRoll(text, pass) {
    const el = $('dlg-roll');
    el.textContent = text || '';
    el.className = text ? (pass ? 'pass' : 'fail') : '';
  }

  // ------------------------------------------------------------ documents

  showDoc(id) {
    const d = DOCS[id];
    $('doc-title').textContent = d.title;
    $('doc-body').textContent = d.body;
    $('doc-pencil').innerHTML = d.pencil ? `<b>${esc(d.pencil.label)}</b>${esc(d.pencil.text)}` : '';
    $('doc-pencil').classList.toggle('show', !!d.pencil);
    $('doc').querySelector('.parchment').classList.toggle('wheel', d.seal === 'wheel');
    this.show('doc');
  }

  // ------------------------------------------------------------ journal

  renderJournal(tab = this.journalTab) {
    this.journalTab = tab;
    document.querySelectorAll('#journal .tab[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const s = this.game.state;
    const body = $('journal-body');
    let html = '';
    if (tab === 'objectives') {
      const open = s.objectives.filter((o) => !o.done);
      const done = s.objectives.filter((o) => o.done);
      for (const o of open) html += `<div class="entry"><div class="h">${esc(o.title || 'Objective')}</div>${esc(o.text)}</div>`;
      for (const o of done) html += `<div class="entry done">${esc(o.text)}</div>`;
      if (!s.objectives.length) html = '<p class="muted">Nothing yet.</p>';
    } else if (tab === 'clues') {
      if (!s.clues.length) html = '<p class="muted">You have learned nothing yet. Listen. Look. Read.</p>';
      for (const id of s.clues.slice().reverse()) {
        const c = CLUES[id];
        html += `<div class="entry"><div class="h">${esc(c.title)}</div>${esc(this.game.clueText(id))}</div>`;
      }
    } else if (tab === 'items') {
      for (const id of s.items) {
        const it = ITEMS[id];
        html += `<div class="entry item">${itemIcon(id)}<div><div class="h">${esc(it.name)}</div>${esc(it.desc)}`;
        if (it.doc) html += `<br><button class="read" data-doc="${it.doc}">Read</button>`;
        html += '</div></div>';
      }
    } else if (tab === 'character') {
      const bg = BACKGROUNDS[s.background];
      const next = LEVELS[s.level] ?? null;
      html += `<div class="entry"><div class="h">${esc(bg.name)} · Insight ${s.level}</div>${esc(bg.perk)}<br><span class="muted">Insight: ${Math.floor(s.xp)}${next !== null ? ' / ' + next : ''}${s.points ? ' · ' + s.points + ' point(s) to spend' : ''}</span></div><div class="char-grid">`;
      for (const k of Object.keys(STAT_NAMES)) {
        const [name, desc] = STAT_NAMES[k];
        let pips = '';
        for (let i = 0; i < 6; i++) pips += `<span class="pip ${i < s.stats[k] ? 'on' : ''}"></span>`;
        html += `<div class="stat"><div class="name">${name}</div><div class="desc">${desc}</div><div class="val"><span class="pips">${pips}</span>${s.points > 0 && s.stats[k] < 6 ? `<button class="plus" data-stat="${k}">+</button>` : ''}</div></div>`;
      }
      html += '</div>';
    }
    body.innerHTML = html;
    body.querySelectorAll('button.read').forEach((b) => b.addEventListener('click', () => this.game.readDoc(b.dataset.doc, true)));
    body.querySelectorAll('button.plus').forEach((b) => b.addEventListener('click', () => {
      this.game.spendPoint(b.dataset.stat);
      this.renderJournal('character');
    }));
  }

  // ------------------------------------------------------------ keypad

  openKeypad(onTry) {
    this.code = [0, 0, 0, 0];
    const dials = $('dials');
    dials.innerHTML = '';
    this.code.forEach((_, i) => {
      const d = document.createElement('div');
      d.className = 'dial';
      d.innerHTML = `<button data-d="1">▲</button><div class="digit">0</div><button data-d="-1">▼</button>`;
      d.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        this.code[i] = (this.code[i] + Number(b.dataset.d) + 10) % 10;
        d.querySelector('.digit').textContent = this.code[i];
        this.game.audio.sfx('select');
      }));
      dials.appendChild(d);
    });
    $('keypad-msg').textContent = '';
    $('btn-keypad-try').onclick = () => onTry(this.code.join(''));
    $('btn-keypad-cancel').onclick = () => this.game.closeOverlay();
    this.show('keypad');
  }

  keypadDigit(n) {
    // typing digits shifts them in from the right
    this.code.shift();
    this.code.push(n);
    document.querySelectorAll('#dials .digit').forEach((el, i) => (el.textContent = this.code[i]));
  }

  keypadMsg(t) { $('keypad-msg').textContent = t; }

  // ------------------------------------------------------------ fades

  fade(on, red = false) {
    $('fade').classList.toggle('red', red);
    $('fade').classList.toggle('on', on);
  }

  card(html) {
    const c = $('card');
    if (html) {
      c.innerHTML = html;
      c.classList.add('show');
    } else c.classList.remove('show');
  }
}
