/**
 * 共享 CSV 状态机解析器（server/main.ts 与 mcp/data-tools-server.mjs 共用）。
 *
 * 支持：引号内逗号、引号内换行（\n / \r\n 归一为 \n）、双引号转义（""）、
 * UTF-8 BOM、CRLF、空行跳过；引号未闭合时显式抛错，禁止静默截断。
 * 无第三方依赖，可直接被 Node.js ESM（.mjs）与 tsx（TS）导入。
 */

/** 切分 CSV 为二维单元格数组（含表头，跳过空行） */
export function parseCsvRows(text) {
  return parseCsvRecords(String(text ?? '')).rows.map((r) => r.cells);
}

/**
 * 解析 CSV 并返回表头与每行的起始行号（1-based，便于 rejects 定位）。
 * 单元格两端空白会被 trim，与既有标准表口径一致。
 */
export function parseCsvRecords(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const records = [];
  let cells = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let startLine = 1;
  let i = 0;

  const pushRecord = () => {
    cells.push(field);
    const trimmed = cells.map((c) => c.trim());
    // 空行（非引号内触发）跳过；不把孤立空行当成一行数据
    if (!(trimmed.length === 1 && trimmed[0] === '')) {
      records.push({ line: startLine, cells: trimmed });
    }
    cells = [];
    field = '';
  };

  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      if (ch === '\r') {
        if (src[i + 1] === '\n') {
          field += '\n';
          i += 2;
        } else {
          field += '\n';
          i++;
        }
        line++;
        continue;
      }
      field += ch;
      if (ch === '\n') line++;
      i++;
      continue;
    }

    if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === ',') {
      cells.push(field);
      field = '';
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      pushRecord();
      i++;
      line++;
      startLine = line;
      continue;
    }
    field += ch;
    i++;
  }

  if (inQuotes) {
    throw new Error(`CSV 解析失败：引号未闭合（起始于第 ${startLine} 行）`);
  }
  if (field !== '' || cells.length > 0) {
    pushRecord();
  }

  if (records.length === 0) return { header: [], rows: [] };
  const header = records[0].cells;
  return { header, rows: records.slice(1) };
}

/** 解析 CSV 为对象数组（表头 + trim 后的单元格） */
export function parseCsv(text) {
  const { header, rows } = parseCsvRecords(text);
  return rows.map((r) => {
    const row = {};
    header.forEach((h, idx) => {
      row[h] = r.cells[idx] ?? '';
    });
    return row;
  });
}

/** 单个 CSV 行的序列化：含逗号/引号/换行时自动加引号并转义双引号 */
export function stringifyCsvLine(cells) {
  return cells
    .map((c) => {
      const s = String(c ?? '');
      if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    })
    .join(',');
}

/** 序列化为 UTF-8 CSV 文本（含表头与末尾换行） */
export function stringifyCsv(header, rows) {
  const lines = [stringifyCsvLine(header)];
  for (const row of rows) {
    const cells = Array.isArray(row)
      ? row
      : header.map((h) => row[h] ?? '');
    lines.push(stringifyCsvLine(cells));
  }
  return lines.join('\n') + '\n';
}
