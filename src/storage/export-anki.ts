import { fields, type ExportRow } from './export-fields'

export function exportTsv(rows: ExportRow[]) {
  const quote = (text: string) => '"' + text.replaceAll('"', '""') + '"'
  return [
    '#separator:Tab',
    '#html:false',
    ...rows.map(row => fields(row).map(quote).join('\t')),
  ].join('\n')
}
