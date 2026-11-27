const inlineLiteral = /(`+[^\n`]+`+|\$[^$\n]+\$|\\\([^\n]*?\\\))/g
const structure = /^(?:\||#{1,6}\s|>\s|[-*+]\s|\d+[.)]\s|\\\[|\$\$)/
const navigation =
  /^(?:skip to (?:main )?content|copy code|back to top|previous page|next page|page \d+ of \d+)$/i
const doiLine = /^(?:doi\s*:\s*)?(?:https?:\/\/(?:dx\.)?doi\.org\/)?10\.\d{4,9}\/\S+$/i
// Leave comma-delimited vectors and bracketed code expressions intact.
const numberedCitation =
  /(?<=[\p{L}\p{N}%)\u201d\u2019])[ \t]+(?:\[\d+(?:[ \t]*[-\u2013][ \t]*\d+)?\][ \t]*)+(?=[.,;:!?)]|$)/gu
const authorCitation =
  /[ \t]+\([\p{Lu}][\p{L}'\u2019-]+(?: et al\.| (?:&|and) [\p{Lu}][\p{L}'\u2019-]+),[ \t]*(?:19|20)\d{2}[a-z]?\)/gu

function prose(line: string, reduce: boolean) {
  return line
    .split(inlineLiteral)
    .map((part, index) => {
      if (index % 2) return part
      const clean = part
        .replace(/\u00ad/g, '')
        .replace(/\u200b/g, ' ')
        .replace(/[\ufb00-\ufb06]/g, ligature => ligature.normalize('NFKC'))
        .replace(/[^\S\n]+/g, ' ')
      return reduce ? clean.replace(authorCitation, '').replace(numberedCitation, '') : clean
    })
    .join('')
    .trim()
}

function format(text: string, reduce: boolean) {
  const output: string[] = []
  let closing: string | undefined
  let wrap = false
  let softBreak = false
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = raw.trim()
    if (closing) {
      output.push(raw)
      if (trimmed === closing) closing = undefined
      continue
    }
    const fence = /^(?:`{3,}|~{3,})/.exec(trimmed)?.[0]
    if (fence || trimmed === '$$' || trimmed === '\\[') {
      closing = fence ?? (trimmed === '\\[' ? '\\]' : '$$')
      output.push(raw)
      wrap = false
      continue
    }
    const structured = structure.test(trimmed)
    const line = structured ? raw.trimEnd() : prose(raw, reduce)
    if (reduce && !structured && (navigation.test(line) || doiLine.test(line))) continue
    if (!line) {
      if (output.at(-1)) output.push('')
    } else if (wrap && !structured) {
      output[output.length - 1] += (softBreak && /^\p{L}/u.test(line) ? '' : ' ') + line
    } else {
      output.push(line)
    }
    wrap = !!line && !structured
    softBreak = /\u00ad\s*$/.test(raw)
  }
  return output.join('\n').trim()
}

export function formatPassage(text: string) {
  return format(text, false)
}

export function reducePassageContext(text: string) {
  return format(text, true) || text.trim()
}
