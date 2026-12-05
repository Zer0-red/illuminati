// All narrative content: items, clues, documents, dialogue trees and endings.
// Dialogue nodes: { speaker, text, onEnter(g), options: [{ text, next | end, cond(g), check:{stat,dc,id}, pass, fail, effect(g) }] }

export const BACKGROUNDS = {
  physician: {
    name: 'The Physician',
    blurb: 'You have sat with the dying and lied to the grieving. Your pulse does not betray you.',
    stats: { charm: 2, perception: 2, cunning: 1, nerve: 3 },
    perk: 'Clinical Calm — suspicion fades twice as fast while you are unobserved.',
  },
  journalist: {
    name: 'The Journalist',
    blurb: "Élise learned the trade from you. You know how to read a room, and a drawer.",
    stats: { charm: 1, perception: 3, cunning: 3, nerve: 1 },
    perk: 'Nose for a Story — every clue grants half again as much Insight.',
  },
  aristocrat: {
    name: 'The Disgraced Heir',
    blurb: 'Your family once had a seat at tables like these. You still know which fork to use, and which lie.',
    stats: { charm: 3, perception: 1, cunning: 2, nerve: 2 },
    perk: 'Old Blood — Sentinels are slower to grow suspicious of you.',
  },
};

export const STAT_NAMES = {
  charm: ['Charm', 'Flatter, persuade and bluff.'],
  perception: ['Perception', 'Notice what others hide.'],
  cunning: ['Cunning', 'Pick locks, see through lies, work ciphers.'],
  nerve: ['Nerve', 'Keep your voice steady when it matters.'],
};

export const LEVELS = [0, 60, 150, 270, 400];

export const ITEMS = {
  invitation: { name: "Élise's Invitation", desc: 'Black card, gold edge, an embossed eye. Admit one to the Winter Masque of the House of Vauclair.' },
  letter: { name: "Élise's Letter", desc: 'The letter you found in her desk.', doc: 'elise_letter' },
  rules_card: { name: 'Rules of the Masque', desc: 'A card edged in black, pressed on you by the Majordomo.', doc: 'rules' },
  hairpin: { name: 'Silver Hairpin', desc: "The Baroness's hairpin. Long, stiff, and very good for old locks." },
  missive: { name: "The Baron's Missive", desc: 'A folded note in a cramped, elegant hand, addressed to the Warden.', doc: 'missive' },
  baron_note: { name: 'Note on "the Journalist"', desc: "The Baron's instructions concerning Élise.", doc: 'baron_note' },
  ledger: { name: 'The Ledger of Debts', desc: 'Three centuries of names, sums and favours, bound in red leather. It is heavier than it looks.', doc: 'ledger' },
  obsidian_key: { name: 'Obsidian Key', desc: 'A key of black volcanic glass, cold as a coin from a grave. An eye is cut into its bow.' },
  tithe_letter: { name: 'Letter Sealed with a Wheel', desc: 'Found in the tithe slot of the red doors. Its wax is pressed with a wheel of five spokes, and Élise has written in its margin.', doc: 'tithe_letter' },
  notebook: { name: "Élise's Notebook", desc: 'Pages torn from her reporter\'s notebook, folded small.', doc: 'notebook' },
};

export const CLUES = {
  baroness: { title: 'The Lady in Feathers', text: 'The Baroness Ysolde de Vauclair helped you. Élise is held somewhere below the Sanctum, alive until the Solstice rite ends.', xp: 25 },
  ysolde_bruise: { title: 'A bruise beneath the lace', text: "The Baroness is not one of them by choice. Her husband's hand left marks.", xp: 15 },
  notebook_hint: { title: 'Where the Founder keeps watch', text: 'Élise hid her pages "where the Founder keeps his eye on things."', xp: 10 },
  librarian_saw: { title: 'The Librarian remembers', text: 'Élise read the Codex, then stood before the Founder\'s portrait in the Gallery "for a very long time".', xp: 15 },
  codex_hint: { title: 'The Codex Oculi', text: "The Cardinal says the Order's secrets are chained in the Library, in the Founder's own hand.", xp: 10 },
  cipher_rule: { title: 'Three steps back', text: 'The Order writes every word three letters forward. Read three letters back and the Eye speaks plainly.', xp: 25 },
  codex: { title: 'The Cipher of the Eye', text: 'Every letter is shifted three places forward (A→D, B→E…). To read it, shift each letter three places back (D→A, E→B…).', xp: 30 },
  motto: { title: 'Lux in tenebris', text: '"Light in darkness" — the motto of the Order of the Eye.', xp: 5 },
  ledger_hint: { title: 'The Ledger of Debts', text: 'The Banker boasts of a ledger holding three centuries of debts — kept in the vault beneath the Counting House, east of the foyer.', xp: 15 },
  vault_hint: { title: 'A sentimental Founder', text: '"The vault remembers the year the Eye first opened."', xp: 20 },
  founding_date: { title: 'The Founding', text: 'The House and the Order were founded on the same night: the first of May, 1776.', xp: 20 },
  annals: { title: 'Annals of the House', text: 'The Vauclairs lent to every crown in Europe and survived every revolution — because the revolutions owed them money too.', xp: 15 },
  founder_plaque: { title: "The Founder's plaque", text: 'Anselm de Vauclair "opened the Eye" on the Kalends of May, MDCCLXXVI — that is, 1776.', xp: 20 },
  missive: { title: "The Baron's missive", text: 'A note to the Warden: tonight\'s word is "VLOHQWLXP". It must be enciphered.', xp: 25 },
  baron_note: { title: 'The river', text: 'After the rite, a "physician" will see to Élise\'s memory. "If that fails, the river."', xp: 25 },
  word: { title: "Tonight's word", text: 'Deciphered: VLOHQWLXP, three letters back, reads SILENTIUM.', xp: 40 },
  saw_baron: { title: 'The Baron', text: 'Baron Lucien de Vauclair: pale, patient eyes, painted slightly too bright.', xp: 10 },
  accounts: { title: 'Accounts receivable', text: 'The clerks\' ledgers list debts that pass from parents to children. The Order never lets anyone repay.', xp: 15 },
  crypt_gate: { title: 'The iron gate', text: 'A stair behind the Sanctum altar descends into the dark. The gate is locked, and the keyhole is cut in the shape of an eye.', xp: 10 },
  wheel_doors: { title: 'Red doors in the vault', text: 'Behind the Ledger: two red doors, each bearing a gilt wheel of five spokes, under a frieze that reads DOMVS · ROTALDI. A brass slot in one leaf is engraved DECIMA — "the tenth".', xp: 15 },
  the_wheel: { title: 'The Wheel above the Eye', text: 'Every year the Vauclairs send a tenth of everything to Rome, to the House of Rotaldi and its Marchese. In Trastevere the Rotaldi are known as "la famiglia del crimine" — the crime family. The Order of the Eye is only their debt collector.', xp: 40 },
  notebook: { title: "Élise's notebook", text: 'Her notes on the Ledger: ministers, judges, newspaper owners. And: "The crypt key is kept with the Ledger. The vault opens on the Founding."', xp: 40 },
};

export const DOCS = {
  elise_letter: {
    title: 'A letter, found in Élise\'s desk',
    body: `My dear,

If you are reading this I have not come home, and you have done the one thing I asked you not to do — you have opened my desk.

I got in. The Winter Masque at the Château de Vauclair: the oldest money in Europe, in masks, pretending to be no one. They call themselves the Order of the Eye. Every name you have ever read in a newspaper owes them something, and they keep it all written down.

I am going back tomorrow night. They ask a word at the door — NOCTURNE. There is a second invitation under the blotter, and my spare mask. Do not use them.

If I do not come home, do not go to the police. The police are not ours.

Burn this.

— É.`,
  },
  rules: {
    title: 'The Rules of the Masque',
    body: `I.   The mask is never removed.

II.  No guest shall run within these halls.

III. The private chambers of the family are closed to guests.

IV.  In the Sanctum, the circle is not crossed.

Lux in tenebris.`,
  },
  codex: {
    title: 'Codex Oculi — folio III',
    body: `As the Eye beholds the world, so is the world written.

Let every word of the Order be set three steps forward in the alphabet, that the profane may read only nonsense; and let the initiate, looking three steps back, read plainly. Thus A shall be written D, and B shall be written E, and so the whole of the letters, turning about like the heavens.

What is lent is never forgiven. What is owed is never repaid. What is seen is never forgotten.

Lux in tenebris.

— A. de V., on the Kalends of May, in the year MDCCLXXVI, when the Eye was opened.`,
  },
  annals: {
    title: 'Annals of the House of Vauclair (vol. II)',
    body: `…Anselm de Vauclair, banker to four crowns, held that a house which lends to all is owed by all, and therefore can be harmed by none.

In the Terror, when the great families of France lost their lands and their heads, the Vauclairs lost neither; the Committee of Public Safety, it was discovered, owed them a considerable sum.

His grand-daughter Marguerite instituted the Winter Masque in 1888 "so that the debtors may come as no one, and leave as ours."

The Ledger has been kept, without interruption and without a single page lost, since the first of May, 1776.`,
  },
  missive: {
    title: "The Baron's missive",
    body: `To the Warden of the Sanctum.

Tonight's word:

        V L O H Q W L X P

Burn this after reading.

— L. de V.`,
  },
  baron_note: {
    title: 'A note, in the same hand',
    body: `Re: the journalist.

She has seen the Ledger, or enough of it. She is to be kept below until the rite of the Solstice is concluded.

Afterwards, Dr. Marchetti will see to her memory, as he has before.

If that fails — the river.

— L.`,
  },
  ledger: {
    title: 'The Ledger of Debts',
    body: `The pages are vellum, then rag paper, then fine modern stock: the same columns for two hundred and fifty years. Name. Sum. Collateral. Date of Collection.

The collateral is rarely money. A vote. A verdict. An editorial. A war declared a month late. A son.

You recognise names on every page: ministers, judges, archbishops, the owner of the newspaper Élise writes for. Beside each, in red ink, the same two words —

NOT YET.

At the foot of every page, in an older and smaller hand, a tenth of the column's total is carried over to a line of its own, marked with a tiny wheel and a single word: DECIMA.`,
  },
  notebook: {
    title: "Élise's notebook",
    body: `— Ledger of Debts. Saw it for ninety seconds before the Sentinel came back. Three ministers. Two judges of the high court. Le Matin's owner. Payments in gold, and in favours.

— They don't buy people. They LEND to them, and never let them repay. Debts pass to children.

— The vault opens on the Founding (Anselm was sentimental). The key to the crypt is kept with the Ledger.

— Lucien knows. I think the Baroness knows I know he knows.

— If anyone finds this: get it OUT. Get both out.`,
  },
};

DOCS.tithe_letter = {
  title: 'A letter that came the other way',
  body: `To the Baron de Vauclair, keeper of the Ledger in the North.

The tenth part of the year's collections was received at Rome on the Feast of the Epiphany, short by eleven names. The Marchese is patient. The Marchese was patient with your house before it was a house, and he would not like you to mistake patience for forgetfulness.

Remember what your Founder was before the Wheel lent him the price of his first bank: a clerk with good handwriting. Remember what your Order was before the Wheel gave it something to watch: a club for gentlemen who liked candles.

The Eye sees. The Wheel turns.
Rota omnia volvit.

— for the House of Rotaldi, by the hand of its secretary`,
  seal: 'wheel',
  pencil: {
    label: "In the margin, in pencil — Élise's hand",
    text: `R. = ROTALDI. Rome, Trastevere. Papal nobility; marchesi since the 1500s. Nothing in any archive, any register, any paper. Then I asked an old woman at the fish market. She spat on the ground. "Quelli? La famiglia del crimine." The crime family. Everyone in the quarter knows. No one in any newspaper.

The Vauclairs are not the top. Nobody in this house is. The Eye is just the debt collector.`,
  },
};

export const EXAMINE = {
  front_doors: 'Barred, and barred from the outside. The Masque does not end until dawn.',
  mosaic: 'An eye inlaid in the marble floor, in black and gold. Every guest who enters walks across it. Perhaps that is the point.',
  mirror: 'Your own mask looks back at you from the dark glass. For a moment you are not certain which of you is wearing it.',
  musicians: 'The quartet plays without looking up. Their masks have no eye-holes at all.',
  owl: 'A gilded owl — the bird of Minerva, who sees in the dark. The Order\'s oldest emblem, older even than the Eye.',
  armour: 'A gilded king on a gilded throne, his crown slipped a little askew. The plinth reads REX DEBITOR — "the debtor king". Every royal house in Europe once owed this one money.',
  sarcophagus: 'A Vauclair, in marble, hands folded over a stone ledger. The inscription reads: SOLVIT — "He paid." Someone has scratched a line through it.',
  skulls: 'An ossuary. The skulls are labelled in a neat clerk\'s hand — not with names, but with sums.',
  portrait_101: 'A Vauclair in powdered wig and scarlet sash. The painter has given him the family\'s eyes: pale, patient, and slightly too bright.',
  portrait_102: 'A woman in burgundy silk, smiling at nothing. Her hand rests on a closed book.',
  portrait_201: 'Anselm de Vauclair as a young man. In the corner of the canvas, so small it might be a flaw, an eye within a triangle.',
  portrait_302: 'A young woman in a dark dress, painted with unusual tenderness. A small brass plate: YSOLDE, ON HER WEDDING DAY.',
  portrait_401: 'GASPARD DE VAUCLAIR (1780–1851). "Who bought the debts of a dying empire for a single franc."',
  portrait_402: 'HÉLÈNE DE VAUCLAIR (1752–1819). "The Owl." First Grand Mistress of the Order of the Eye.',
  portrait_403: 'AUGUSTIN DE VAUCLAIR (1811–1870). Died in his sleep, the night before he was to testify before the Senate.',
  portrait_404: 'A man painted wearing a mask. The plaque reads only: THE UNNAMED, c. 1890. The family records do not give his name. On his signet ring, so small it might be a flaw in the paint, is a wheel of five spokes.',
  wheel_doors: 'Two tall doors in the far wall of the vault, lacquered the red of old blood, each bearing a gilt wheel of five spokes. Not the Eye. Not the Owl. Something the Vauclairs keep behind their own gold. In the frieze above, in gilt capitals: DOMVS · ROTALDI — "the House of Rotaldi". There is no keyhole on this side. A brass plate on the right leaf has a slot cut in it, like a poor-box in a church, and is engraved DECIMA: "the tenth".',
  portrait_405: 'MARGUERITE DE VAUCLAIR (1849–1931). Founder of the Winter Masque. "Let them come as no one, and leave as ours."',
  portrait_406: 'CASIMIR DE VAUCLAIR (1902–1979). Father of the present Baron. Kept the Ledger through two wars without losing a single page.',
  bust: 'A marble bust, its eyes carved blank. Somebody has left a fresh red rose at its base.',
  globe: 'An antique globe. Small gold eyes have been pinned into a dozen capital cities.',
  gold: 'Gold bars, stacked like bricks. You have never seen so much money, and somehow it is the least valuable thing in the room.',
  altar: 'A black stone altar. On it, a golden chalice, and a book of names open to a fresh page.',
  stair_up: 'The stair winds back up toward the Sanctum, and the chanting.',
};

// --------------------------------------------------------------- dialogue

const back = (to = 'hub') => ({ text: '(Ask something else.)', next: to });

export const DIALOGUES = {
  majordomo: {
    start: (g) => (g.flag('admitted') ? 'again' : 'greet'),
    nodes: {
      greet: {
        speaker: 'The Majordomo',
        text: 'A tall figure in a black bauta blocks the inner doors, white-gloved hands folded. "Good evening. You arrive late — the Masque began at the stroke of eleven." The blank mask tilts. "The word, if you please."',
        options: [
          { text: '"Nocturne."', next: 'admitted' },
          { text: '"Surely a guest of my standing is not made to recite passwords like a schoolchild."', check: { stat: 'charm', dc: 9, id: 'majordomo_charm' }, pass: 'charm_ok', fail: 'charm_fail' },
          { text: '"I… the word escapes me."', next: 'forgot' },
        ],
      },
      charm_fail: {
        speaker: 'The Majordomo',
        text: '"A guest of your standing would know that everyone recites it. Everyone." He waits.',
        onEnter: (g) => g.addSuspicion(10, 'The Majordomo does not care for your tone.'),
        options: [{ text: '"…Nocturne."', next: 'admitted' }],
      },
      forgot: {
        speaker: 'The Majordomo',
        text: '"Then it will come back to you. It always does — or the guest does not."',
        onEnter: (g) => g.addSuspicion(12, 'The Majordomo is watching you closely.'),
        options: [{ text: '"Nocturne. Forgive me."', next: 'admitted' }],
      },
      charm_ok: {
        speaker: 'The Majordomo',
        text: '"…Of course. Forgive an old servant his habits." He steps aside — but the blank mask lingers on you a moment too long.',
        options: [{ text: '(Continue.)', next: 'admitted' }],
      },
      admitted: {
        speaker: 'The Majordomo',
        text: '"Welcome to the Château de Vauclair. The Baron\'s house is your house tonight — within its rules."',
        onEnter: (g) => g.setFlag('admitted'),
        options: [
          { text: '"What rules?"', next: 'rules' },
          { text: '"I know the rules."', next: 'rules_skip' },
        ],
      },
      rules: {
        speaker: 'The Majordomo',
        text: '"Four, and they are old. The mask is never removed. One does not run in these halls. The private chambers of the family — the Baron\'s study, the counting house — are closed to guests. And in the Sanctum, one does not cross the circle." He presses a black-edged card into your hand.',
        onEnter: (g) => g.addItem('rules_card'),
        options: [
          { text: '"And if a guest breaks them?"', next: 'consequence' },
          { text: '"Thank you."', next: 'farewell' },
        ],
      },
      consequence: {
        speaker: 'The Majordomo',
        text: '"Then the guest is no longer a guest." A pause, perfectly polite. "The ballroom is through the great doors. Do enjoy the music."',
        options: [{ text: '(Go in.)', end: true }],
      },
      rules_skip: {
        speaker: 'The Majordomo',
        text: '"Then you will not need reminding." He presses a black-edged card into your hand regardless. "The ballroom is through the great doors."',
        onEnter: (g) => g.addItem('rules_card'),
        options: [{ text: '(Go in.)', end: true }],
      },
      farewell: {
        speaker: 'The Majordomo',
        text: '"The ballroom is through the great doors. Do enjoy the music."',
        options: [{ text: '(Go in.)', end: true }],
      },
      again: {
        speaker: 'The Majordomo',
        text: '"Is something amiss?"',
        options: [
          { text: '"I\'m looking for a woman. Élise Varenne."', cond: (g) => !g.flag('asked_majordomo'), next: 'names' },
          { text: '"Which rooms are open to guests?"', next: 'rooms' },
          { text: '"Nothing. Good night."', end: true },
        ],
      },
      names: {
        speaker: 'The Majordomo',
        text: '"There are no names at the Masque. Only the faces we choose." The bauta does not move. "I would choose mine more carefully."',
        onEnter: (g) => { g.setFlag('asked_majordomo'); g.addSuspicion(8, 'Asking after names was unwise.'); },
        options: [back('again')],
      },
      rooms: {
        speaker: 'The Majordomo',
        text: '"The ballroom, of course. The Library and the Gallery of Ancestors are open tonight — the Baron is proud of his collections. The study and the counting house are private."',
        options: [back('again')],
      },
    },
  },

  lady: {
    start: (g) => (g.flag('lady_helped') ? 'after' : 'greet'),
    nodes: {
      greet: {
        speaker: 'The Lady in Feathers',
        text: 'She regards you through a crest of white plumes, a goblet of something dark untouched in her gloved hands. "You walk like someone looking for a door, darling. Out — or in?"',
        options: [
          { text: '"I\'m looking for someone. A woman who came here three nights ago."', next: 'probe' },
          { text: '"Who are you?"', next: 'who', cond: (g) => !g.flag('lady_who') },
          { text: '"Just admiring the house."', next: 'admire', cond: (g) => !g.flag('lady_admire') },
          { text: '"Excuse me."', end: true },
        ],
      },
      who: {
        speaker: 'The Lady in Feathers',
        text: '"Tonight? No one at all. That is rather the point of a mask." She turns a ring on her finger — a gold owl with garnet eyes.',
        onEnter: (g) => g.setFlag('lady_who'),
        options: [back('greet')],
      },
      admire: {
        speaker: 'The Lady in Feathers',
        text: '"Everyone admires it. It was built to be admired — and paid for by people who were never once invited."',
        onEnter: (g) => g.setFlag('lady_admire'),
        options: [back('greet')],
      },
      probe: {
        speaker: 'The Lady in Feathers',
        text: 'The plumes go very still. "Careful. Names are a dangerous currency in this house."',
        options: [
          { text: '(Study her closely.)', check: { stat: 'perception', dc: 8, id: 'lady_perceive' }, pass: 'perceive_ok', fail: 'perceive_fail' },
          { text: '"Please. She\'s my sister. Her name is Élise."', next: 'sister' },
        ],
      },
      perceive_ok: {
        speaker: 'The Lady in Feathers',
        text: 'Her glass trembles, very slightly. Beneath the lace at her wrist: a fresh bruise, the shape of fingers. She is not one of them by choice. You lower your voice. "He hurt you too." A long breath behind the feathers. "…Yes."',
        onEnter: (g) => g.addClue('ysolde_bruise'),
        options: [{ text: '"Then help me. Her name is Élise."', next: 'sister' }],
      },
      perceive_fail: {
        speaker: 'The Lady in Feathers',
        text: 'You cannot read her. The mask is too good — or you are too tired.',
        options: [{ text: '"Please. She\'s my sister. Élise."', next: 'sister' }],
      },
      sister: {
        speaker: 'The Lady in Feathers',
        text: '"Your sister." For a long moment, nothing. Then, very quietly: "She asked too many questions, and she wrote the answers down. The Sentinels took her on the second night."',
        options: [{ text: '"Where is she?"', next: 'reveal' }],
      },
      reveal: {
        speaker: 'The Lady in Feathers',
        text: '"Below the Sanctum. Alive, I think — until the Solstice rite is over. The Sanctum lies behind the curtained doors at the head of this room. The Warden will ask you for tonight\'s word, and only my husband knows it."',
        options: [{ text: '"Your husband?"', next: 'husband' }],
      },
      husband: {
        speaker: 'The Baroness Ysolde',
        text: '"Lucien. The Baron de Vauclair." She says it like the name of an illness. "He writes the word in the Order\'s cipher and keeps it in the locked drawer of his desk — in his study, west of the foyer." She presses something cold into your palm: a long silver hairpin. "The locks in this house are old. Like everything else in it."',
        onEnter: (g) => {
          g.addItem('hairpin');
          g.addClue('baroness');
          g.setFlag('lady_helped');
          g.completeObjective('mingle');
          g.setObjective('study', "Find tonight's word in the Baron's study, west of the foyer. The desk drawer is locked.");
        },
        options: [
          { text: '"Why are you helping me?"', next: 'why' },
          { text: '"Did Élise tell you anything else?"', next: 'notebook' },
        ],
      },
      why: {
        speaker: 'The Baroness Ysolde',
        text: '"Because she reminded me of the woman I was before I married a house." She glances toward the curtained doors. "Go. People are beginning to notice that we are talking."',
        onEnter: (g) => g.setFlag('lady_why'),
        options: [
          { text: '"Did Élise tell you anything else?"', next: 'notebook', cond: (g) => !g.flag('hint_notebook') },
          { text: '(Leave her.)', end: true },
        ],
      },
      notebook: {
        speaker: 'The Baroness Ysolde',
        text: '"Only once. She said she had hidden her pages \'where the Founder keeps his eye on things.\' I never understood what she meant."',
        onEnter: (g) => { g.setFlag('hint_notebook'); g.addClue('notebook_hint'); },
        options: [
          { text: '"Why are you helping me?"', next: 'why', cond: (g) => !g.flag('lady_why') },
          { text: '"Thank you."', end: true },
        ],
      },
      after: {
        speaker: 'The Baroness Ysolde',
        text: '"Don\'t linger with me. He has eyes everywhere in this house — some of them painted."',
        options: [
          { text: '"Where is the study again?"', next: 'where' },
          { text: '"What did Élise hide?"', next: 'notebook', cond: (g) => !g.flag('hint_notebook') },
          { text: '(Leave her.)', end: true },
        ],
      },
      where: {
        speaker: 'The Baroness Ysolde',
        text: '"West of the foyer — and through the Library, if you would rather not be seen from the hall. The Sentinels walk the Library and the study in turns. Watch their eyes, and walk softly."',
        options: [{ text: '(Leave her.)', end: true }],
      },
    },
  },

  cardinal: {
    start: () => 'greet',
    nodes: {
      greet: {
        speaker: 'The Cardinal',
        text: (g) => g.flag('cardinal_met') ? '"Back again, little lamb?"' : 'A figure in scarlet silks and a white bauta inclines his head. "Ah. Another lamb among the wolves. Or another wolf among the lambs?"',
        onEnter: (g) => g.setFlag('cardinal_met'),
        options: [
          { text: '"What is this gathering, really?"', next: 'gathering', cond: (g) => !g.flag('c_gather') },
          { text: '"Tell me of the Order."', next: 'order', cond: (g) => !g.flag('c_order') },
          { text: '"Your Eminence wears his vestments a little too comfortably for a man of God."', check: { stat: 'cunning', dc: 9, id: 'cardinal_cunning' }, pass: 'cunning_ok', fail: 'cunning_fail' },
          { text: '"Your blessing, Eminence."', end: true },
        ],
      },
      gathering: {
        speaker: 'The Cardinal',
        text: '"A communion. Once a year, on the longest night, the Order of the Eye gathers to remember what it owns." He sips. "Which is to say — everything."',
        onEnter: (g) => g.setFlag('c_gather'),
        options: [back('greet')],
      },
      order: {
        speaker: 'The Cardinal',
        text: '"Ordo Oculi. We are bankers, of a sort. We lend, and we collect — not always in gold." He gestures westward with a ringed hand. "The Library keeps the Codex Oculi, in the Founder\'s own hand. Its secrets are chained, but not hidden. Most men are simply too bored to read them. Lux in tenebris, as we say."',
        onEnter: (g) => {
          g.setFlag('c_order');
          g.addClue('codex_hint');
          g.addClue('motto');
          if (!g.hasClue('codex')) g.setObjective('codex', 'Read the Codex Oculi in the Library (west of the ballroom).');
        },
        options: [back('greet')],
      },
      cunning_ok: {
        speaker: 'The Cardinal',
        text: 'A dry laugh behind the bauta. "Clever. I am a cardinal on alternate Thursdays." He leans close. "A gift, for the cleverness: the Order writes every word three letters forward. Read three letters back, and the Eye speaks plainly. That is all the Codex teaches, really."',
        onEnter: (g) => g.addClue('cipher_rule'),
        options: [back('greet')],
      },
      cunning_fail: {
        speaker: 'The Cardinal',
        text: '"Mind your own mask, child. It is slipping."',
        onEnter: (g) => g.addSuspicion(10, 'The Cardinal is not amused.'),
        options: [back('greet')],
      },
    },
  },

  banker: {
    start: () => 'greet',
    nodes: {
      greet: {
        speaker: 'The Banker',
        text: (g) => g.flag('banker_met') ? 'The golden mask turns toward you. The coin keeps walking across his knuckles.' : 'A man in a golden mask walks a coin across his knuckles. "Do you know what this house was built on? Debt. Every stone, a promissory note."',
        onEnter: (g) => g.setFlag('banker_met'),
        options: [
          { text: '"Whose debt?"', next: 'whose', cond: (g) => !g.flag('b_whose') },
          { text: '"A man of your talents must know how the vault is opened."', check: { stat: 'charm', dc: 9, id: 'banker_charm' }, pass: 'charm_ok', fail: 'charm_fail' },
          { text: '"And who are you?"', next: 'who', cond: (g) => !g.flag('b_who') },
          { text: '"Good evening."', end: true },
        ],
      },
      who: {
        speaker: 'The Banker',
        text: '"The man who counts. The Baron rules; I tally. It is a happier arrangement than it sounds."',
        onEnter: (g) => g.setFlag('b_who'),
        options: [back('greet')],
      },
      whose: {
        speaker: 'The Banker',
        text: '"Everyone\'s. Princes, presidents, archbishops, the men who own your morning paper. Three centuries of names in one book — the Ledger of Debts. It sleeps in the vault beneath the Counting House, east of the foyer." The coin stops. "Not that anyone could open it."',
        onEnter: (g) => {
          g.setFlag('b_whose');
          g.addClue('ledger_hint');
          g.setObjective('vault', 'Find a way into the vault in the Counting House, east of the foyer.');
        },
        options: [back('greet')],
      },
      charm_ok: {
        speaker: 'The Banker',
        text: 'He laughs, delighted to be flattered. "Anselm de Vauclair, our Founder, was a sentimental man. The vault remembers the year the Eye first opened." He taps the side of his golden nose. "I have said far too much."',
        onEnter: (g) => g.addClue('vault_hint'),
        options: [back('greet')],
      },
      charm_fail: {
        speaker: 'The Banker',
        text: '"Flattery is a currency too, and yours is counterfeit." He turns his golden back on you.',
        onEnter: (g) => g.addSuspicion(6, 'The Banker took note of your question.'),
        options: [{ text: '(Leave.)', end: true }],
      },
    },
  },

  librarian: {
    start: () => 'greet',
    nodes: {
      greet: {
        speaker: 'The Librarian',
        text: 'An old man in a scholar\'s mask peers at you over painted spectacles. "Shh. Even tonight, this is a library."',
        options: [
          { text: '"What is the chained book on the lectern?"', next: 'codex', cond: (g) => !g.flag('l_codex') },
          { text: '"Tell me about the Vauclairs."', next: 'family', cond: (g) => !g.flag('l_family') },
          { text: '"Have you seen a young woman here? One who asked questions?"', next: 'woman', cond: (g) => !g.flag('l_woman') },
          { text: '"Forgive the interruption."', end: true },
        ],
      },
      codex: {
        speaker: 'The Librarian',
        text: '"The Codex Oculi, in the Founder\'s own hand. Read it if you wish. It cannot leave this room — and neither, some say, can its more enthusiastic readers."',
        onEnter: (g) => g.setFlag('l_codex'),
        options: [back('greet')],
      },
      family: {
        speaker: 'The Librarian',
        text: '"Anselm founded the House and the Order on the same night — the first of May, seventeen seventy-six. A Bavarian fashion, at the time. He lent to every crown in Europe, and his heirs have been collecting ever since. Lucien, the present Baron, is the most… attentive of them."',
        onEnter: (g) => { g.setFlag('l_family'); g.addClue('founding_date'); },
        options: [back('greet')],
      },
      woman: {
        speaker: 'The Librarian',
        text: '"Many young women ask questions. Few of them ask in libraries." He lowers his voice. "She read the Codex, and the Annals. Then she went to the Gallery and stood before the Founder\'s portrait for a very long time. I have not seen her since."',
        onEnter: (g) => { g.setFlag('l_woman'); g.setFlag('hint_notebook'); g.addClue('librarian_saw'); },
        options: [back('greet')],
      },
    },
  },

  warden: {
    start: (g) => (g.flag('sanctum_admitted') ? 'admitted' : 'greet'),
    nodes: {
      greet: {
        speaker: 'The Warden',
        text: 'A figure in a red lacquered mask stands before the curtained doors, a staff across his chest. "Beyond this door the rite of the Solstice is kept. Speak tonight\'s word — or return to the dance."',
        options: [
          { text: '"Silentium."', cond: (g) => g.flag('knows_word'), next: 'correct' },
          { text: '"Vlohqwlxp."', cond: (g) => g.hasItem('missive') && !g.flag('knows_word'), next: 'wrong' },
          { text: '"Lux in tenebris."', cond: (g) => g.hasClue('motto'), next: 'wrong' },
          { text: '"Nocturne."', next: 'wrong' },
          { text: '"The Baron is expecting me. Stand aside."', check: { stat: 'charm', dc: 13, id: 'warden_bluff' }, pass: 'correct', fail: 'bluff_fail' },
          { text: '"I\'ll return."', end: true },
        ],
      },
      wrong: {
        speaker: 'The Warden',
        text: (g) => (g.flag('warden_warned') ? '"Twice." The staff comes down.' : '"No." The staff shifts in his hands. "Return to the dance. I will not ask twice."'),
        onEnter: (g) => {
          if (g.flag('warden_warned')) {
            g.later(() => g.caught('The Warden calls for the Sentinels.'));
          } else {
            g.setFlag('warden_warned');
            g.addSuspicion(30, 'The Warden will remember your face.');
          }
        },
        options: [{ text: '(Withdraw.)', end: true }],
      },
      bluff_fail: {
        speaker: 'The Warden',
        text: '"The Baron expects no one. The Baron is already inside."',
        onEnter: (g) => g.addSuspicion(30, 'The Warden saw through you.'),
        options: [{ text: '(Withdraw.)', end: true }],
      },
      correct: {
        speaker: 'The Warden',
        text: 'A long silence. Then the staff lowers. "Pass, brother. Whatever you see within, you did not see." The curtains part. "And remember — you do not cross the circle."',
        onEnter: (g) => g.admitToSanctum(),
        options: [{ text: '(Enter the Sanctum.)', end: true }],
      },
      admitted: {
        speaker: 'The Warden',
        text: '"Go in. Silence."',
        options: [{ text: '(Nod.)', end: true }],
      },
    },
  },

  elise: {
    start: () => 'wake',
    nodes: {
      wake: {
        speaker: 'Élise',
        text: 'Her mask is white and blank, its eyes painted shut. Beneath it she is breathing — slow, drugged breaths. You unbuckle the straps that hold her to the bier, and her fingers find yours. "…You came. You stupid— you came." A weak laugh. "He\'s coming. Not Lucien — the old one. The one Lucien is afraid of. He always comes down after the rite."',
        options: [{ text: '"Can you walk?"', next: 'walk' }],
      },
      walk: {
        speaker: 'Élise',
        text: '"If you hold me up." Above you, on the stair: footsteps. Slow. Unhurried. The steps of a man who has never once in his life needed to hurry.',
        onEnter: (g) => g.setFlag('elise_freed'),
        options: [{ text: '(Turn to face the stair.)', end: true }],
      },
    },
  },

  grandmaster: {
    start: () => 'arrive',
    nodes: {
      arrive: {
        speaker: 'The Grand Master',
        text: 'He comes down with two Sentinels at his back, the golden rays of his mask catching the candlelight. "So. The sibling." The voice is warm, educated, almost kind, with the music of Rome somewhere beneath the French. "You wear our face rather well. Better than she did."',
        options: [
          { text: '"Who are you? You are not the Baron."', next: 'who' },
          { text: '"Let her go."', next: 'who' },
        ],
      },
      who: {
        speaker: 'The Marchese Rotaldi',
        onEnter: (g) => g.unmaskGM(),
        text: (g) => 'He lifts the golden mask away. You were braced for the Baron' + (g.hasClue('saw_baron') ? ' — the pale, too-bright eyes from the portrait in the study.' : '.') + ' It is not him. It is an old man, older than the stair he came down: a Roman face, all bone and patience, with eyes as dark and still as wells. At his throat a gilt clasp holds the crimson closed — a wheel of five spokes' + (g.flag('wheel') ? ', the same wheel as on the red doors behind the Ledger.' : '.') + ' "Lucien is upstairs, pouring the wine. He kneels very gracefully; it is the thing he does best." A small bow. "Ottaviano Rotaldi, Marchese di Roccavelata. The Order calls me Grand Master. In Rome the people have a less flattering name for my family."',
        options: [
          { text: '"What do they call you?"', cond: (g) => !g.flag('wheel'), next: 'crime' },
          { text: '"La famiglia del crimine. The crime family. I read your letter — the one behind the red doors."', cond: (g) => g.flag('wheel'), next: 'crime' },
          { text: '"Let her go."', next: 'letgo' },
        ],
      },
      crime: {
        speaker: 'The Marchese Rotaldi',
        text: (g) => (g.flag('wheel')
          ? 'Something like delight crosses his face. "You went through Lucien\'s vault and read my post. Élise did the same; it is how she came to be lying there." '
          : '"La famiglia del crimine," he says, fondly, as if it were a nickname from school. "The crime family. ') + (g.flag('wheel') ? '"' : '') + 'The market women of Trastevere have called us that since the days of Pope Sixtus, and they have never once been wrong — merely impolite." He lifts a gloved hand toward the vaults above: the Sanctum, the Ledger, the whole glittering house. "The Eye watches. The Owl remembers. The Vauclairs lend. And once a year a tenth of everything they have watched and remembered and lent comes home to Rome. Every order has an order above it, child. Mine simply has none."',
        onEnter: (g) => g.setFlag('named_wheel'),
        options: [{ text: '"Let her go."', next: 'letgo' }],
      },
      letgo: {
        speaker: 'The Marchese Rotaldi',
        text: '"And then? You will go to the newspapers — ours. To the police — ours. The courts, the ministries, the bank that holds your mortgage…" He spreads his gloved hands. "We are not a conspiracy, you see. We are a continuity. Governments are weather. We are the climate."',
        options: [{ text: '(Continue.)', next: 'hub' }],
      },
      hub: {
        speaker: 'The Marchese Rotaldi',
        text: '"So. What are we to do with the two of you?"',
        options: [
          {
            text: '"I have the Ledger of Debts — and Élise\'s notebook. Every name, every sum, in her hand and in Lucien\'s. Copies are already outside these walls."',
            cond: (g) => g.hasItem('ledger') && g.hasItem('notebook'),
            next: 'witness',
          },
          {
            text: '"I have the Ledger. Let us walk out of here, or it burns — or worse, it is read."',
            cond: (g) => g.hasItem('ledger'),
            check: { stat: 'nerve', dc: 10, id: 'gm_nerve' },
            pass: 'bargain',
            fail: 'bargain_fail',
          },
          { text: '"What would it cost? For her to live?"', next: 'offer' },
          { text: '"You will have to stop me."', next: 'defy' },
        ],
      },
      witness: {
        speaker: 'The Marchese Rotaldi',
        text: (g) => 'For the first time, something moves behind those still, dark eyes. He looks at the Ledger, at the notebook, at you. "Copies," he says. "Copies," you agree — whether or not it is true.' + (g.flag('wheel') ? ' His gaze drops to the letter in your hand, the wheel pressed into its red wax, and stays there a moment too long.' : '') + ' The silence lasts a very long time. Then the Marchese laughs softly and steps aside. "Lucien\'s book. Lucien\'s names. Lucien\'s problem." He sounds almost pleased. "Go. The Wheel has outlived a hundred newspapers."',
        options: [{ text: '(Lift Élise and walk past him.)', effect: (g) => g.ending('witness') }],
      },
      bargain: {
        speaker: 'The Marchese Rotaldi',
        text: 'Your voice does not shake. He studies you the way a jeweller studies a stone. "Very well. Take her. Take Lucien\'s book. And understand — the moment a single name is printed, the bargain ends. For you. For her. For anyone who has ever loved either of you. We have been patient with far older families than yours."',
        options: [{ text: '(Take Élise and go.)', effect: (g) => g.ending('bargain') }],
      },
      bargain_fail: {
        speaker: 'The Marchese Rotaldi',
        text: 'Your voice cracks on the last word. He hears it. "Paper burns," he says gently, and the Sentinels step forward.',
        options: [{ text: '(…)', effect: (g) => g.ending('unmasked') }],
      },
      offer: {
        speaker: 'The Marchese Rotaldi',
        text: '"Only this." From his robes he draws a mask of plain, beautiful gold. "Take the oath — not to Lucien; to me. She will wake in a hospital far from here and remember nothing — not this house, not tonight, not you. And you will remember everything. Forever."',
        options: [
          { text: '(Take the golden mask.) "I will take the oath."', effect: (g) => g.ending('initiate') },
          { text: '"Never."', next: 'hub' },
        ],
      },
      defy: {
        speaker: 'The Marchese Rotaldi',
        text: '"As you wish." He does not raise his voice. In five hundred years, no Rotaldi has had to.',
        options: [{ text: '(…)', effect: (g) => g.ending('unmasked') }],
      },
    },
  },
};

export const ENDINGS = {
  witness: {
    title: 'The Witness',
    body: `You carry Élise up through the Sanctum. The robed ones part for you in silence, masks turning to follow — but no one raises a hand. At the great doors the Majordomo bows, exactly as deeply as he did when you arrived.

Dawn finds you on the road to the city, Élise asleep against your shoulder, the Ledger heavy in your coat.

The story runs eleven days later. Three ministers resign. A judge takes early retirement. A bank you have never heard of quietly ceases to exist. The Château de Vauclair is sold to a holding company no one can trace. Its registered office is in Rome.

Not one name in the story is Rotaldi. The Ledger never held theirs. It was only ever the receipt.

It is not justice. But it is light, in a very dark room.

You still check the locks twice each night. Some eyes, once opened, do not close. And in a palazzo in Trastevere, with a wheel above its door, an old man reads the story over his coffee — and turns the page.`,
  },
  bargain: {
    title: 'The Bargain',
    body: `The Marchese lets you go. He even smiles. Lucien de Vauclair, waiting at the head of the stair, does not.

Élise recovers, slowly. She never writes the story. Neither do you. The Ledger sits in a safe-deposit box in a city neither of you will name, and it is the only reason you are both alive.

Every year on the longest night, a black-edged envelope arrives with no return address and a Roman postmark. Inside is a single white feather — and a card bearing a small gilt wheel, and two words in red ink.

NOT YET.

You are not free. You are merely permitted.`,
  },
  initiate: {
    title: 'The Initiate',
    body: `The golden mask is cold, and then it is warm, and then you cannot remember it ever being otherwise.

Élise wakes in a hospital three hundred kilometres away, with a story about a skiing accident and no memory of the winter. When she asks where you were, you tell her you were travelling for work. She believes you. Everyone always does.

Your name appears in the Ledger now, in a column that does not record debts. Once a year you carry the tenth to Rome yourself, and kneel, very gracefully, as Lucien taught you.

Next Solstice, you stand in the circle. You do not cross it. You hold the staff, and you watch the doors, and when a young stranger arrives late, with the wrong word and the wrong eyes, you are the one who asks them — kindly, so kindly —

to remove their mask.`,
  },
  unmasked: {
    title: 'Unmasked',
    body: `"Remove your mask."

You do, because there is nothing else to do. A hundred painted faces look at your real one, and then they look away, bored, as if you had never been there at all.

Hands take you. The candles gutter.

Your name is never printed in any newspaper. No one comes asking. Your friends remember you fondly, and a little less each year, and if anyone mentions the Château de Vauclair, the conversation simply… moves on.

Somewhere in a red leather book, beside your name, someone has written:

PAID.`,
  },
};
