import React, { useEffect, useMemo, useState } from 'react';
import type { GujiPageChar } from '../../core/guji-pages';
import type { GujiTableView, TableCellView } from '../../core/guji-tables';
import { useI18n } from '../../i18n';

/** 超过这么多字的表分批补行；首批与之后每批也按它折算 */
export const BIG_TABLE_CHARS = 1800;
const BATCH_CHARS = 1200;

/**
 * 一整张表（spec/12 §八）：原生 `<table>`，表头行吸顶、表头列吸左；表自己在一个限高的框里滚。
 * 一格按制表位拆成的几截是几个上下（或左右）相接的格，之间不画线，所以同一行里各格的后半截从同一高度起头。
 * 字由外层渲染（标点、专名、点字、选中与正文同一套）。
 */
export function TableBlock({ table, convert, renderLine, onProgress }: {
  table: GujiTableView;
  convert?: (s: string) => string;
  renderLine: (line: GujiPageChar[]) => React.ReactNode;
  /** 只有分批补行的大表才报：又补了一批、是否补完 */
  onProgress?: (key: string, done: boolean) => void;
}) {
  const { t } = useI18n();
  const rows = useMemo(() => {
    const out: TableCellView[][] = Array.from({ length: table.rows }, () => []);
    for (const c of table.cells) out[c.row - 1].push(c);
    return out;
  }, [table]);
  const big = table.chars.length > BIG_TABLE_CHARS;
  /** 从第 from 行起再取约 budget 字的行；不停在一格的几截中间 */
  const rowsWithin = (from: number, budget: number) => {
    let i = from, sum = 0;
    while (i < rows.length && (i <= table.headRows || sum < budget || rows[i - 1].some((c) => c.more))) {
      sum += rows[i++].reduce((n, c) => n + c.lines.reduce((m, l) => m + l.length, 0) + 1, 0);
    }
    return i;
  };
  const [shown, setShown] = useState(() => (big ? rowsWithin(0, BIG_TABLE_CHARS) : rows.length));
  const done = !big || shown >= rows.length;
  useEffect(() => {
    if (!big) return;
    onProgress?.(table.key, done);
    if (done) return;
    const timer = setTimeout(() => setShown((n) => rowsWithin(n, BATCH_CHARS)), 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [big, shown, done, table]);

  const cell = (c: TableCellView) => {
    const Tag = c.th ? 'th' : 'td';
    const cls = [
      c.more ? (table.row === 'tier' ? 'is-more-right' : 'is-more-down') : '',
      c.missing ? 'is-missing' : '',
      c.row <= table.headRows ? 'is-head-row' : '',
      c.col <= table.headCols ? 'is-head-col' : '',
    ].filter(Boolean).join(' ');
    return (
      <Tag
        key={c.col}
        rowSpan={c.rowSpan > 1 ? c.rowSpan : undefined}
        colSpan={c.colSpan > 1 ? c.colSpan : undefined}
        {...(c.th ? { scope: c.row <= table.headRows ? 'col' : 'row' } : {})}
        className={cls || undefined}
        title={c.missing ? t('reader.tableCellMissing') : undefined}
      >
        {c.lines.map((line, i) => <div key={line[0]?.id ?? i}>{renderLine(line)}</div>)}
        {c.todo && c.lines.length === 0 && <span className="guji-table-todo">{t('reader.tableCellTodo')}</span>}
      </Tag>
    );
  };
  const trs = (from: number, to: number) => rows.slice(from, to).map((cs, i) => <tr key={from + i}>{cs.map(cell)}</tr>);
  const shownRows = Math.min(shown, rows.length);
  const zh = (s: string) => (convert ? convert(s) : s);
  return (
    <figure className="guji-table" data-table-key={table.key} data-table-row={table.row}>
      {table.title && <figcaption>{zh(table.title)}</figcaption>}
      <div className="guji-table-scroll" tabIndex={0} role="group" aria-label={table.title ? zh(table.title) : t('reader.table')}>
        <table>
          {table.headRows > 0 && <thead>{trs(0, table.headRows)}</thead>}
          <tbody>{trs(table.headRows, shownRows)}</tbody>
        </table>
      </div>
      {table.note && <p className="guji-table-note">{zh(table.note)}</p>}
    </figure>
  );
}
