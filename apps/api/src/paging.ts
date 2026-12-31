import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

export type PageQuery = { q?: unknown; page?: unknown };
const PAGE_SIZE = 50;

/** `?q=&page=` of a staff list: 50 rows a page, counted from 0. */
export function paging(query: PageQuery = {}, size = PAGE_SIZE) {
  const page = Math.min(Math.max(Math.trunc(Number(query.page)) || 0, 0), 1_000_000);
  const needle = typeof query.q === 'string' ? query.q.trim().toLowerCase().slice(0, 200) : '';
  return { limit: size, offset: page * size, needle };
}

/** True when any of the columns contains the text, ignoring case. `%` and `_` are ordinary characters. */
export const contains = (needle: string, ...cols: AnyColumn[]): SQL | undefined =>
  needle ? sql`strpos(lower(concat_ws(' ', ${sql.join(cols, sql`, `)})), ${needle}) > 0` : undefined;
