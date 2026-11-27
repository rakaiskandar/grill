declare module 'sql.js' {
  interface Database {
    run(sql: string, values?: (number | string)[]): Database
    export(): Uint8Array
    close(): void
  }
  export default function init(options: {
    locateFile: (name: string) => string
  }): Promise<{ Database: new () => Database }>
}
