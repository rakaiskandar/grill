import JSZip from 'jszip'
import initSqlJs from 'sql.js'
import { escapeHtml, fields, type ExportRow } from './export-fields'

export function exportTsv(rows: ExportRow[]) {
  const quote = (text: string) => '"' + text.replaceAll('"', '""') + '"'
  return [
    '#separator:Tab',
    '#html:false',
    ...rows.map(row => fields(row).map(quote).join('\t')),
  ].join('\n')
}

// Legacy Anki collection schema inside collection.anki2.
const schema = `
CREATE TABLE col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text);
CREATE TABLE notes (id integer primary key, guid text, mid integer, mod integer, usn integer, tags text, flds text, sfld integer, csum integer, flags integer, data text);
CREATE TABLE cards (id integer primary key, nid integer, did integer, ord integer, mod integer, usn integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, left integer, odue integer, odid integer, flags integer, data text);
CREATE TABLE revlog (id integer primary key, cid integer, usn integer, ease integer, ivl integer, lastIvl integer, factor integer, time integer, type integer);
CREATE TABLE graves (usn integer, oid integer, type integer);
CREATE INDEX ix_notes_csum ON notes(csum);
CREATE INDEX ix_cards_nid ON cards(nid);
CREATE INDEX ix_cards_sched ON cards(did,queue,due);`

export async function exportAnki(rows: ExportRow[]): Promise<Blob> {
  const sql = await initSqlJs({ locateFile: () => chrome.runtime.getURL('sql-wasm.wasm') })
  const db = new sql.Database()
  const timestamp = Date.now()
  const mod = Math.floor(timestamp / 1000)
  const mid = 1700000000001,
    did = 1700000000002
  const model = {
    id: mid,
    name: 'grill citation',
    type: 0,
    mod,
    usn: -1,
    sortf: 0,
    did,
    flds: ['Question', 'Answer', 'Quote', 'Source'].map((name, ord) => ({
      name,
      ord,
      sticky: false,
      rtl: false,
      font: 'Arial',
      size: 20,
      media: [],
    })),
    tmpls: [
      {
        name: 'Recall',
        ord: 0,
        qfmt: '{{Question}}',
        afmt: '{{FrontSide}}<hr id="answer">{{Answer}}<blockquote>{{Quote}}</blockquote>{{Source}}',
        did: null,
        bqfmt: '',
        bafmt: '',
      },
    ],
    css: '.card { font-family: sans-serif; }',
    latexPre: '',
    latexPost: '',
    latexsvg: false,
    req: [[0, 'all', [0]]],
    tags: [],
    vers: [],
  }
  const deck = {
    id: did,
    name: 'grill',
    mod,
    usn: -1,
    desc: '',
    dyn: 0,
    conf: 1,
    collapsed: false,
    browserCollapsed: false,
    extendNew: 0,
    extendRev: 0,
    newToday: [0, 0],
    revToday: [0, 0],
    lrnToday: [0, 0],
    timeToday: [0, 0],
  }
  const config = {
    id: 1,
    name: 'Default',
    mod,
    usn: -1,
    dyn: false,
    autoplay: true,
    maxTaken: 60,
    replayq: true,
    timer: 0,
    new: { delays: [1, 10], ints: [1, 4], initialFactor: 2500, order: 1, perDay: 20, bury: false },
    rev: { perDay: 200, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, bury: false },
    lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
  }
  try {
    db.run(schema)
    db.run('INSERT INTO col VALUES (1,?,?,?,11,0,0,0,?,?,?,?,?)', [
      mod,
      timestamp,
      timestamp,
      JSON.stringify({ curDeck: did, activeDecks: [did], nextPos: rows.length + 1 }),
      JSON.stringify({ [mid]: model }),
      JSON.stringify({ [did]: deck }),
      JSON.stringify({ 1: config }),
      '{}',
    ])
    for (const [i, row] of rows.entries()) {
      const id = timestamp + i
      const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(row.card.front))
      const checksum = new DataView(digest).getUint32(0)
      const values = fields(row).map(value =>
        escapeHtml(value.replaceAll('\x1f', ' ')).replace(/\r?\n/g, '<br>'),
      )
      const url = row.citation.sourceUrl
      if (/^https?:\/\//i.test(url)) {
        const escaped = escapeHtml(url)
        values[3] =
          values[3].slice(0, -escaped.length) +
          '<a href="' +
          escaped.replaceAll('"', '&quot;') +
          '">' +
          escaped +
          '</a>'
      }
      db.run('INSERT INTO notes VALUES (?,?,?,?, -1, ?,?,?,?,0,?)', [
        id,
        row.card.id,
        mid,
        mod,
        '',
        values.join('\x1f'),
        row.card.front,
        checksum,
        '',
      ])
      db.run('INSERT INTO cards VALUES (?,?,?,0,?,-1,0,0,?,0,0,0,0,0,0,0,0,?)', [
        id,
        id,
        did,
        mod,
        i + 1,
        '',
      ])
    }
    const zip = new JSZip()
    zip.file('collection.anki2', db.export())
    zip.file('media', '{}')
    return await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
  } finally {
    db.close()
  }
}
