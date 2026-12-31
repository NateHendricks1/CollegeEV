export function forEachCSV(inputText: string, callback: (row: string[]) => void) {
  const text = inputText.replace(/^\uFEFF/, "");
  let row: string[] = [];
  let i = 0;
  while (i < text.length) {
    let field = "";
    if (text.charCodeAt(i) === 34) {
      i++;
      for (;;) {
        const quote = text.indexOf('"', i);
        if (quote === -1) throw new Error("Unterminated quoted CSV field");
        field += text.slice(i, quote);
        if (text.charCodeAt(quote + 1) === 34) {
          field += '"';
          i = quote + 2;
        } else {
          i = quote + 1;
          break;
        }
      }
    } else {
      const start = i;
      while (i < text.length) {
        const c = text.charCodeAt(i);
        if (c === 44 || c === 10 || c === 13) break;
        i++;
      }
      field = text.slice(start, i);
    }
    row.push(field);
    if (text.charCodeAt(i) === 44) {
      i++;
      if (i === text.length) row.push("");
    } else if (text.charCodeAt(i) === 10 || text.charCodeAt(i) === 13) {
      if (text.charCodeAt(i) === 13 && text.charCodeAt(i + 1) === 10) i++;
      i++;
      callback(row);
      row = [];
    } else if (i < text.length) {
      throw new Error("Unexpected character in CSV at offset " + i);
    }
  }
  if (row.length) callback(row);
}

export function readObjects(text: string, required: readonly string[], select?: (row: Record<string, string>) => boolean, initial?: (values: string[], headers: string[]) => boolean): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  let headers: string[] | undefined;
  let indices: number[] = [];
  forEachCSV(text, (values) => {
    if (!headers) {
      headers = values;
      indices = required.map((name) => {
        const index = values.indexOf(name);
        if (index < 0) throw new Error("CSV is missing column " + name);
        return index;
      });
      return;
    }
    if (values.length === 1 && values[0] === "") return;
    if (initial && !initial(values, headers)) return;
    const row: Record<string, string> = {};
    required.forEach((name, i) => { row[name] = values[indices[i]!] ?? ""; });
    if (!select || select(row)) rows.push(row);
  });
  if (!headers) throw new Error("Empty CSV");
  return rows;
}
