import { fields, escapeHtml, type ExportRow } from './export-fields'

export function exportMarkdown(rows: ExportRow[]) {
  const lines = ['| Question | Answer | Quote | Source |', '| --- | --- | --- | --- |']
  for (const row of rows) {
    const cells = fields(row).map(value =>
      escapeHtml(value).replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>'),
    )
    lines.push('| ' + cells.join(' | ') + ' |')
  }
  return lines.join('\n')
}
