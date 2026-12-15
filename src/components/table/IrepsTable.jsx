import LoadingIndicator from "../LoadingIndicator";
/* eslint-disable no-unused-vars -- JSX tags are used by React. */
// The one iREPS table. Every table in iREPS is this component with different
// columns and rows: the same bands, headings, filters, pagination, colours and
// spacing, so a worker never has to learn a table twice (owner, 2026-09-23).
//
// A page gives it:
//   columns  [{ key, label, group?, filter, value(row), sortValue?, render?, align? }]
//   groups   [{ key, label }]  — the bands above the headings, optional
//   rows     the rows themselves
//   rowKey   how to identify a row
// It owns sorting and pagination. Filters can be controlled by a page so KPI
// cards and column filters share the same state. Downloads are standard.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DownloadButtons from "../DownloadButtons";
import SalesRangeFilterModal from "../../pages/sales/components/SalesRangeFilterModal";
import { EMPTY_SALES_RANGE_FILTER, getSalesRangeFilterButtonLabel } from "../../pages/sales/salesUtils.js";
import {
  DatetimeFilterButton,
  DatetimeFilterModal,
  EMPTY_DATETIME_FILTER,
} from "../DatetimeFilter";
import { IREPS_TABLE_TOKENS as T } from "./irepsTableTokens.js";
import { irepsTablePinnedKeys, irepsTablePinnedLayout } from "./irepsTablePinning.js";
import {
  IREPS_TABLE_DEFAULT_PAGE_SIZE,
  IREPS_TABLE_PAGE_SIZES,
  filterIrepsTableRows,
  irepsTableBands,
  irepsTableFilterActive,
  irepsTableSelectOptions,
  irepsTableDownloadColumns,
  paginateIrepsTableRows,
  sortIrepsTableRows,
  openingOrder,
} from "./irepsTableModel.js";

export default function IrepsTable({
  title = "Rows",
  columns = [],
  groups = [],
  rows = [],
  rowKey = (row, index) => row?.id ?? index,
  defaultSort = {},
  defaultPageSize = IREPS_TABLE_DEFAULT_PAGE_SIZE,
  // A successful edit can return its table to page one. Background stream
  // updates leave the reader's current page alone.
  resetPageKey,
  emptyText = "No rows match the current filters.",
  loading = false,
  showLoadingSpinner = false,
  loadingText = "Loading…",
  toolbar = null,
  showRowCount = true,
  showClearFilters = true,
  columnControls = null,
  onRowsShown = null,
  filters: controlledFilters,
  onFiltersChange,
  extraFiltersActive = false,
  onClearFilters = null,
  searchValue = null,
  searchLabel = "Search all row fields",
  searchPlaceholder = "IDs, meters, addresses, reasons, references…",
  downloads = {},
  showDownloads = true,
  filterRows = null,
  // Pages with KPIs can reuse the same domain-filtered rows here, avoiding a
  // second pass. filterRows remains the domain matching contract.
  filteredRows: providedFilteredRows = null,
  stickyHeader = true,
  // Owner, 10 October 2026, on the Meter Registry. Off by default: IrepsTable
  // is shared by every registry, so these are switched on one table at a time
  // rather than changing eight at once.
  stickyFirstColumn = false,
  // Pin a named column even when optional columns appear before it.
  stickyColumnKey = null,
  // Opt in to several adjacent pinned columns; existing single-column props still work.
  stickyColumnKeys = null,
  topScrollbar = true,
  maxHeight,
  rowStyle,
  onRowClick,
}) {
  const topScrollRef = useRef(null);
  const bottomScrollRef = useRef(null);
  const bodyScrollRef = useRef(null);
  const tableRef = useRef(null);
  const stickyTopRef = useRef(null);
  const horizontalOffsetRef = useRef(0);
  const [tableWidth, setTableWidth] = useState(0);
  const [stickyMetrics, setStickyMetrics] = useState({ top: 0 });
  const [pinnedLayout, setPinnedLayout] = useState({ offsets: {}, width: 0 });
  const pageScroll = stickyHeader && maxHeight == null;
  const pinnedKeys = irepsTablePinnedKeys(columns.map(column => ({ key: column.key })), { stickyColumnKeys, stickyColumnKey, stickyFirstColumn });
  const pinnedSignature = JSON.stringify(pinnedKeys);
  const columnSignature = JSON.stringify(columns.map(column => column.key));
  const naturalOffsets = irepsTablePinnedLayout(JSON.parse(columnSignature), pinnedLayout.columnWidths).offsets;
  const pinStyle = (column, style) => pinnedKeys.includes(column.key)
    ? { ...style, ...(pageScroll ? {
      // Compensate the table's negative margin in table coordinates. Sticky
      // left insets use the nearest scroll ancestor, which may be the app's
      // inset main panel rather than the browser viewport.
      position: "relative",
      left: `max(0px, calc(var(--ireps-horizontal-offset, 0px) + ${(pinnedLayout.offsets[column.key] || 0) - (naturalOffsets[column.key] || 0)}px))`,
    } : { left: pinnedLayout.offsets[column.key] || 0 }) } : null;

  // An overflow:auto ancestor traps sticky headings inside that ancestor, even
  // when it only scrolls horizontally. Page-scrolling tables use overflow:clip
  // and paired horizontal bars instead, keeping the original semantic thead.
  const scrollHorizontally = useCallback((requested) => {
    const body = bodyScrollRef.current;
    const table = tableRef.current;
    if (!body || !table) return;
    const left = Math.max(0, Math.min(requested, table.scrollWidth - body.clientWidth));
    horizontalOffsetRef.current = left;
    table.style.marginLeft = pageScroll ? `${-left}px` : "";
    table.style.setProperty("--ireps-horizontal-offset", `${left}px`);
    for (const element of [topScrollRef.current, bottomScrollRef.current, ...(!pageScroll ? [body] : [])]) {
      if (element && element.scrollLeft !== left) element.scrollLeft = left;
    }
  }, [pageScroll]);

  useEffect(() => {
    const table = tableRef.current;
    if (!table || typeof ResizeObserver === "undefined") return undefined;

    // The body's vertical scrollbar narrows its viewport. Include that gutter
    // in the top strip so both horizontal scrollbars reach the same last column.
    const measure = () => {
      const body = bodyScrollRef.current;
      const gutter = body ? body.offsetWidth - body.clientWidth : 0;
      setTableWidth(table.scrollWidth + gutter);
      const top = stickyTopRef.current?.getBoundingClientRect().height || 0;
      setStickyMetrics((previous) => previous.top === top ? previous : { top });
      const cells = table.querySelectorAll('thead th[scope="col"]');
      const widths = Object.fromEntries(JSON.parse(columnSignature).map((key, index) => [key, cells[index]?.getBoundingClientRect().width || 0]));
      const layout = { ...irepsTablePinnedLayout(JSON.parse(pinnedSignature), widths), columnWidths: widths };
      setPinnedLayout(previous => JSON.stringify(previous) === JSON.stringify(layout) ? previous : layout);
      scrollHorizontally(horizontalOffsetRef.current);
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(table);
    if (bodyScrollRef.current) observer.observe(bodyScrollRef.current);
    if (stickyTopRef.current) observer.observe(stickyTopRef.current);
    table.querySelectorAll('thead th[scope="col"]').forEach(cell => observer.observe(cell));
    window.addEventListener("resize", measure);

    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [topScrollbar, columnSignature, pinnedSignature, scrollHorizontally]);

  useEffect(() => {
    const body = bodyScrollRef.current;
    if (!pageScroll || !body) return undefined;
    const onWheel = (event) => {
      if (event.ctrlKey) return;
      if (!event.shiftKey && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (!delta) return;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? body.clientWidth : 1;
      const before = horizontalOffsetRef.current;
      scrollHorizontally(before + delta * scale);
      if (before !== horizontalOffsetRef.current) event.preventDefault();
    };
    body.addEventListener("wheel", onWheel, { passive: false });
    return () => body.removeEventListener("wheel", onWheel);
  }, [pageScroll, scrollHorizontally]);

  const [internalFilters, setInternalFilters] = useState({});
  const filters = controlledFilters ?? internalFilters;
  const setFilters = onFiltersChange ?? setInternalFilters;
  const [sort, setSort] = useState(defaultSort);
  const [pageState, setPageState] = useState({ page: 1, filters, resetPageKey });
  const page = pageState.filters === filters && pageState.resetPageKey === resetPageKey ? pageState.page : 1;
  const setPage = (nextPage) => setPageState({ page: nextPage, filters, resetPageKey });
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [dateFilterFor, setDateFilterFor] = useState("");
  const [rangeFilterFor, setRangeFilterFor] = useState("");

  const filtered = useMemo(
    () => providedFilteredRows ?? (filterRows ? filterRows(rows, filters) : filterIrepsTableRows(rows, columns, { filters, searchValue })),
    [rows, columns, filters, searchValue, filterRows, providedFilteredRows],
  );

  // THE LATEST UPDATED ROW GOES ON TOP (`registry-tables.md` 12B, owner
  // 12 October 2026: *"in all iREPS tables ... the latest updated row must go
  // on top"*).
  //
  // This is the OPENING order only. The moment a reader clicks a column
  // header, `sort.key` is set and their choice wins - the branch below is
  // skipped entirely.
  //
  // It applies only where a row actually carries a time. A table whose rows
  // carry none keeps the order it was given, because inventing one would be
  // worse than leaving it: `UI-R008` refuses a plausible answer in place of
  // no answer. Such a table is not broken by this rule, it is unaffected, and
  // the gap is a job to fix in its data.
  const sorted = useMemo(() => {
    if (sort?.key) return sortIrepsTableRows(filtered, columns, sort);

    return openingOrder(filtered);
  }, [filtered, columns, sort]);

  const current = paginateIrepsTableRows(sorted, page, pageSize);
  const bands = irepsTableBands(columns, groups);
  const filtersOn = Boolean(extraFiltersActive) || Boolean(String(filters.$search || "").trim()) || columns.some(
    column => column.isFilterActive
      ? column.isFilterActive(filters)
      : irepsTableFilterActive(column, filters[column.key]),
  ) || Boolean(filterRows && Object.values(filters).some(
    value => value && (typeof value === "object" ? value.mode && value.mode !== "ALL" : value !== "ALL"),
  ));

  const lastReportedRowsRef = useRef(null);
  useEffect(() => {
    if (!onRowsShown) return;
    const prev = lastReportedRowsRef.current;
    if (
      prev &&
      prev.callback === onRowsShown &&
      prev.rows.length === sorted.length &&
      prev.rows.every((row, index) => row === sorted[index])
    ) {
      return;
    }
    lastReportedRowsRef.current = { callback: onRowsShown, rows: sorted };
    onRowsShown(sorted);
  }, [sorted, onRowsShown]);

  function setFilter(key, value) {
    setFilters((currentFilters) => ({ ...currentFilters, [key]: value }));
    setPage(1);
  }

  function onSort(key) {
    setPage(1);
    setSort((currentSort) =>
      currentSort.key !== key
        ? { key, direction: "asc" }
        : currentSort.direction === "asc"
          ? { key, direction: "desc" }
          : defaultSort,
    );
  }

  const pagination = (
    <Pagination
      filtersOn={filtersOn}
      showClearFilters={showClearFilters}
      onClear={() => {
        setFilters({});
        onClearFilters?.();
      }}
      page={current.page}
      pageSize={pageSize}
      totalPages={current.totalPages}
      totalRows={sorted.length}
      onPage={setPage}
      onPageSize={(size) => {
        setPageSize(size);
        setPage(1);
      }}
    />
  );

  return (
    <section aria-busy={showLoadingSpinner ? loading : undefined} style={stickyHeader ? styles.frameSticky : styles.frame} aria-label={typeof title === "string" ? title : (downloads.registryName || "Table")}>
      <div ref={stickyTopRef} style={stickyHeader ? styles.stickyTop : undefined}>
      <div style={styles.toolbar}>
        <strong>{title}</strong>
        {loading && showLoadingSpinner && sorted.length > 0 ? <LoadingIndicator>{loadingText}</LoadingIndicator> : null}
        {showRowCount && (
          <span style={{ ...styles.muted, marginLeft: "auto" }} aria-live="polite">
            {sorted.length} of {rows.length} rows
          </span>
        )}
        {toolbar}
        {showDownloads && <DownloadButtons
          registryName={typeof title === "string" ? title : (downloads.registryName || "Rows")}
          fileBaseName="table_rows"
          columns={irepsTableDownloadColumns(columns)}
          visibleRows={sorted}
          {...downloads}
          onFullDownload={downloads.onFullDownload ? () => downloads.onFullDownload(downloads.visibleRows ?? sorted) : null}
        />}
      </div>

      {columnControls}

      {searchValue ? <div style={styles.searchBar}>
        <label style={styles.muted}>
          {searchLabel}
          <input type="search" style={{ ...styles.filter, marginTop: 4 }} value={filters.$search || ""}
            placeholder={searchPlaceholder}
            onChange={event => setFilter("$search", event.target.value)} />
        </label>
      </div> : null}

      {pagination}

      {topScrollbar ? (
        <div
          ref={topScrollRef}
          style={styles.topScroll}
          onScroll={(event) => scrollHorizontally(event.currentTarget.scrollLeft)}
          aria-hidden="true"
        >
          <div style={{ width: tableWidth, height: 1 }} />
        </div>
      ) : null}

      </div>

      <div
        ref={bodyScrollRef}
        style={{ ...(pageScroll ? styles.pageScroll : styles.scroll), maxHeight }}
        onScroll={!pageScroll ? (event) => scrollHorizontally(event.currentTarget.scrollLeft) : undefined}
        onFocusCapture={pageScroll ? (event) => {
          const target = event.target.getBoundingClientRect();
          const viewport = event.currentTarget.getBoundingClientRect();
          const cellIndex = event.target.closest("th, td")?.cellIndex;
          if (pinnedKeys.includes(columns[cellIndex]?.key)) return;
          const visibleLeft = viewport.left + pinnedLayout.width;
          if (target.left < visibleLeft) scrollHorizontally(horizontalOffsetRef.current + target.left - visibleLeft);
          else if (target.right > viewport.right) scrollHorizontally(horizontalOffsetRef.current + target.right - viewport.right);
        } : undefined}
      >
        <table ref={tableRef} style={styles.table}>
          <thead style={stickyHeader ? { position: "sticky", top: pageScroll ? stickyMetrics.top : 0, zIndex: 2, background: T.headBackground } : undefined}>
            {bands.length ? (
              <tr>
                {bands.map((band) => (
                  <th key={band.key} colSpan={band.span} style={styles.band}>
                    {band.label}
                  </th>
                ))}
              </tr>
            ) : null}

            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={sort.key === column.key ? sort.direction === "asc" ? "ascending" : "descending" : undefined}
                  style={{
                    ...styles.head,
                    textAlign: column.align || "left",
                    minWidth: column.minWidth,
                    width: column.width,
                    maxWidth: column.maxWidth,
                    ...pinStyle(column, styles.pinnedHead),
                    ...column.headerStyle,
                  }}
                >
                  {(column.sortable ?? Boolean(column.filter)) ? (
                    <button
                      type="button"
                      style={{
                        ...styles.sortButton,
                        ...(column.align === "right"
                          ? { justifyContent: "flex-end", width: "100%" }
                          : column.align === "center"
                            ? { justifyContent: "center", width: "100%" }
                            : null),
                      }}
                      onClick={() => onSort(column.key)}
                      title={`Sort by ${column.label}`}
                    >
                      <span>{column.label}</span>
                      <span aria-hidden="true">
                        {sort.key === column.key ? (sort.direction === "asc" ? "↑" : "↓") : "↕"}
                      </span>
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
            </tr>

            <tr>
              {columns.map((column) => (
                <th key={column.key} style={{ ...styles.filterCell, minWidth: column.minWidth, width: column.width, maxWidth: column.maxWidth, ...pinStyle(column, styles.pinnedFilter), ...column.headerStyle }}>
                  {column.renderFilter ? column.renderFilter({ filters, setFilter }) : !column.filter ? null : column.filter === "select" ? (
                    <select
                      aria-label={`Filter ${column.label}`}
                      style={styles.filter}
                      value={filters[column.key] === column.filterAllValue ? "" : filters[column.key] || ""}
                      disabled={column.filterDisabled}
                      onChange={(event) => setFilter(column.key, event.target.value)}
                    >
                      <option value="">All</option>
                      {irepsTableSelectOptions(rows, column).map((option) => (
                        <option key={typeof option === "object" ? option.value : option} value={typeof option === "object" ? option.value : option}>
                          {typeof option === "object" ? option.label : option}
                        </option>
                      ))}
                    </select>
                  ) : column.filter === "salesRange" ? (
                    <button type="button" style={styles.filter} onClick={() => setRangeFilterFor(column.key)} aria-label={`Filter ${column.label}`}>
                      {getSalesRangeFilterButtonLabel(filters[column.key] || EMPTY_SALES_RANGE_FILTER)}
                    </button>
                  ) : column.filter === "date" ? (
                    <DatetimeFilterButton
                      filter={filters[column.key] || EMPTY_DATETIME_FILTER}
                      fieldLabel={column.label}
                      onClick={() => setDateFilterFor(column.key)}
                    />
                  ) : (
                    <input
                      aria-label={`Filter ${column.label}`}
                      style={styles.filter}
                      value={filters[column.key] || ""}
                      disabled={column.filterDisabled}
                      onChange={(event) => setFilter(column.key, event.target.value)}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {current.rows.map((row, index) => (
              <tr
                key={rowKey(row, index)}
                // A ROW YOU CAN PRESS CARRIES THE POINTER. That alone is NOT
                // enough and must never be mistaken for enough: a cursor only
                // speaks after the mouse is already on the row, so it cannot
                // tell anyone the row opens something. The owner said it
                // plainly - "there is nothing visually that shows its a btn".
                // The thing he can SEE is a real control drawn in the cell;
                // this only stops the pointer contradicting it.
                style={{
                  ...(index % 2 ? styles.stripeRow : styles.row),
                  ...(onRowClick ? styles.clickableRow : null),
                  ...rowStyle?.(row),
                }}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    style={{ ...styles.cell, minWidth: column.minWidth, width: column.width, maxWidth: column.maxWidth, textAlign: column.align || "left", ...column.cellStyle, ...pinStyle(column, styles.pinnedCell) }}
                  >
                    {column.render ? column.render(row, index) : column.value?.(row)}
                  </td>
                ))}
              </tr>
            ))}

            {!sorted.length ? (
              <tr>
                <td style={styles.cell} colSpan={columns.length}>
                  {loading ? (showLoadingSpinner ? <LoadingIndicator>{loadingText}</LoadingIndicator> : loadingText) : emptyText}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {pageScroll ? <div ref={bottomScrollRef} style={styles.topScroll} onScroll={(event) => scrollHorizontally(event.currentTarget.scrollLeft)} aria-hidden="true"><div style={{ width: tableWidth, height: 1 }} /></div> : null}

      {pagination}

      {rangeFilterFor ? <SalesRangeFilterModal
        columnLabel={columns.find(column => column.key === rangeFilterFor)?.label || ""}
        filter={filters[rangeFilterFor] || EMPTY_SALES_RANGE_FILTER}
        onApply={filter => { setFilter(rangeFilterFor, filter); setRangeFilterFor(""); }}
        onClear={() => { setFilter(rangeFilterFor, EMPTY_SALES_RANGE_FILTER); setRangeFilterFor(""); }}
        onClose={() => setRangeFilterFor("")}
      /> : null}

      {dateFilterFor ? (
        <DatetimeFilterModal
          filter={filters[dateFilterFor] || EMPTY_DATETIME_FILTER}
          fieldLabel={columns.find((column) => column.key === dateFilterFor)?.label || ""}
          onApply={(filter) => {
            setFilter(dateFilterFor, filter);
            setDateFilterFor("");
          }}
          onClear={() => {
            setFilter(dateFilterFor, EMPTY_DATETIME_FILTER);
            setDateFilterFor("");
          }}
          onClose={() => setDateFilterFor("")}
        />
      ) : null}
    </section>
  );
}

// Compound domain filters use the same inputs and spacing as ordinary columns.
export function IrepsTableFilterInput({ value, onChange, placeholder, style, ...props }) {
  return <input {...props} aria-label={props["aria-label"] || placeholder} value={value || ""} onChange={event => onChange(event.target.value)} placeholder={placeholder} style={{ ...styles.filter, ...style }} />;
}

export function IrepsTableFilterSelect({ value, onChange, children, style, ...props }) {
  return <select {...props} value={value ?? "ALL"} onChange={event => onChange(event.target.value)} style={{ ...styles.filter, ...style }}>{children}</select>;
}

function Pagination({ page, pageSize, totalPages, totalRows, onPage, onPageSize, filtersOn, onClear, showClearFilters }) {
  const first = totalRows === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, totalRows);

  return (
    <div style={styles.pagination}>
      <span style={styles.muted}>
        Showing {first}-{last} of {totalRows} rows
      </span>

      <div style={styles.filterAndSize}>
        {showClearFilters && <button type="button" style={styles.clearButton} disabled={!filtersOn} onClick={onClear}>Clear Filters</button>}
        <label style={styles.pageSize}>
        Rows per page
        <select
          style={{ ...styles.filter, width: "auto", minWidth: 55 }}
          value={pageSize}
          onChange={(event) => onPageSize(Number(event.target.value))}
        >
          {IREPS_TABLE_PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>
      </div>

      <div style={styles.pageButtons}>
        <button type="button" style={styles.pageButton} disabled={page <= 1} onClick={() => onPage(1)}>
          First
        </button>
        <button
          type="button"
          style={styles.pageButton}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <span style={styles.muted}>
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          style={styles.pageButton}
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
        <button
          type="button"
          style={styles.pageButton}
          disabled={page >= totalPages}
          onClick={() => onPage(totalPages)}
        >
          Last
        </button>
      </div>
    </div>
  );
}

const styles = {
  clickableRow: { cursor: "pointer" },
  frame: {
    border: `1px solid ${T.border}`,
    borderRadius: T.radius,
    background: T.rowBackground,
    overflow: "hidden",
  },

  // Same card, but clipped rather than hidden. `overflow: hidden` makes an
  // element a scroll container, and a scroll container stops everything inside
  // it sticking to the page - which is why the top block could not stay
  // visible. `clip` cuts the corners the same way and is not a scroll
  // container, so sticky survives it.
  frameSticky: {
    minWidth: 0,
    border: `1px solid ${T.border}`,
    borderRadius: T.radius,
    background: T.rowBackground,
    overflow: "clip",
  },

  // Everything above the rows, held against the top of the screen: the title
  // and its downloads, the pagination, and the scrollbar. Opaque, or the rows
  // show through it as they pass underneath.
  stickyTop: {
    position: "sticky",
    top: 0,
    zIndex: 4,
    background: T.rowBackground,
  },

  toolbar: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    background: T.toolbarBackground,
    borderBottom: `1px solid ${T.border}`,
  },

  pagination: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    background: T.toolbarBackground,
    borderBottom: `1px solid ${T.border}`,
    borderTop: `1px solid ${T.border}`,
  },

  pageSize: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    color: T.mutedText,
    fontSize: T.fontSize,
  },

  pageButtons: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },

  filterAndSize: { display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginLeft: "auto" },
  searchBar: { padding: "10px 14px", maxWidth: 450 },

  pageButton: {
    border: `1px solid ${T.filterBorder}`,
    background: T.rowBackground,
    borderRadius: 6,
    padding: "4px 10px",
    fontSize: T.fontSize,
    fontWeight: 700,
    color: T.accent,
    cursor: "pointer",
  },

  clearButton: {
    border: `1px solid ${T.filterBorder}`,
    background: T.rowBackground,
    color: T.accent,
    borderRadius: 8,
    padding: "6px 12px",
    fontSize: T.fontSize,
    fontWeight: 700,
    cursor: "pointer",
  },

  scroll: { overflowX: "auto" },
  pageScroll: { overflow: "clip", minWidth: 0 },

  // A second scrollbar, above the table. On a long table the only scrollbar is
  // at the foot of it, so reaching the right-hand columns means scrolling down
  // first. Paired with a sticky header this one stays within reach.
  topScroll: {
    overflowX: "auto",
    overflowY: "hidden",
    // Tall enough to grab in every browser; it carries nothing else.
    height: 14,
    borderBottom: `1px solid ${T.border}`,
  },

  // The pinned first column. It must be OPAQUE or the columns sliding under it
  // show through, and it must take the row's own background - stripe, hover or
  // whatever a page sets through rowStyle - or it detaches and reads as a
  // separate little table. `inherit` does both: the row already carries an
  // explicit background.
  pinnedCell: {
    position: "sticky",
    left: 0,
    zIndex: 1,
    background: "inherit",
    borderRight: `1px solid ${T.border}`,
    boxShadow: "2px 0 4px -2px rgba(15,23,42,0.18)",
  },
  pinnedHead: {
    position: "sticky",
    left: 0,
    zIndex: 3,
    background: T.headBackground,
    borderRight: `1px solid ${T.border}`,
    boxShadow: "2px 0 4px -2px rgba(15,23,42,0.18)",
  },
  pinnedFilter: {
    position: "sticky",
    left: 0,
    zIndex: 3,
    background: T.filterRowBackground,
    borderRight: `1px solid ${T.border}`,
    boxShadow: "2px 0 4px -2px rgba(15,23,42,0.18)",
  },

  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: T.fontSize,
    color: T.text,
  },

  band: {
    background: T.bandBackground,
    color: T.text,
    fontSize: T.headingFontSize,
    fontWeight: 800,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    padding: "8px 12px",
    borderBottom: `1px solid ${T.border}`,
    textAlign: "center",
  },

  head: {
    background: T.headBackground,
    color: T.text,
    fontSize: T.headingFontSize,
    fontWeight: 800,
    padding: T.cellPadding,
    borderBottom: `1px solid ${T.border}`,
    textAlign: "left",
    whiteSpace: "nowrap",
  },

  filterCell: {
    background: T.filterRowBackground,
    padding: "6px 10px",
    borderBottom: `1px solid ${T.border}`,
  },

  sortButton: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    border: "none",
    background: "none",
    padding: 0,
    color: "inherit",
    font: "inherit",
    fontWeight: 800,
    cursor: "pointer",
  },

  filter: {
    width: "100%",
    minWidth: 90,
    border: `1px solid ${T.filterBorder}`,
    borderRadius: 6,
    padding: "4px 6px",
    fontSize: T.fontSize,
    background: T.rowBackground,
  },

  row: { background: T.rowBackground },
  stripeRow: { background: T.stripeBackground },

  cell: {
    padding: T.cellPadding,
    borderBottom: `1px solid ${T.border}`,
    verticalAlign: "middle",
  },

  muted: { color: T.mutedText, fontSize: T.fontSize },
};
