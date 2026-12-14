import { useLayoutEffect, useRef } from "react";
import { paginateIrepsTableRows } from "../../components/table/irepsTableModel";
import TalkToUsPagination from "./TalkToUsPagination";
import "./talkToUsRegister.css";

export default function TalkToUsTable({ title, rows, columns, sort, changeSort, size, page, setPage, setSize }) {
  const current = paginateIrepsTableRows(rows, page, size);
  const scroll = useRef(null);
  const rail = useRef(null);
  const pager = useRef(null);
  const table = useRef(null);
  useLayoutEffect(() => {
    const viewport = scroll.current;
    const scrollbar = rail.current;
    const controls = pager.current;
    const contents = table.current;
    function measure() {
      viewport.style.setProperty("--control-height", controls.offsetHeight + "px");
      scrollbar.hidden = contents.scrollWidth <= viewport.clientWidth;
      scrollbar.firstElementChild.style.width = contents.scrollWidth + scrollbar.clientWidth - viewport.clientWidth + "px";
    }
    measure();
    const observer = new ResizeObserver(measure);
    [viewport, controls, contents].forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  const pagerProps = { count: rows.length, current, size, setSize, setPage };

  return (
    <div className="registry">
      <div className="xrail" ref={rail} aria-hidden="true" onScroll={event => { scroll.current.scrollLeft = event.currentTarget.scrollLeft; }}><div /></div>
      <div className="table-scroll" ref={scroll} tabIndex={0} role="region" aria-label={title + " table. Scroll horizontally if needed."}
        onScroll={event => { rail.current.scrollLeft = event.currentTarget.scrollLeft; }}>
        <TalkToUsPagination {...pagerProps} pagerRef={pager} position="top" />
        <table ref={table}>
          <caption className="sr-only">{title}. {rows.length} matching records, showing {size} per page.</caption>
          <thead><tr>{columns.map(({ key, label, sortValue }) => (
            <th key={key} scope="col" aria-sort={sort.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
              {sortValue ? <button type="button" className="sortbtn" onClick={() => changeSort(key)}>{label}
                <span aria-hidden="true">{sort.key === key ? (sort.direction === "asc" ? "↑" : "↓") : "↕"}</span>
              </button> : label}
            </th>
          ))}</tr></thead>
          <tbody>{current.rows.map(row => (
            <tr key={row.id}>{columns.map(column => <td key={column.key}>{column.render(row)}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
      <TalkToUsPagination {...pagerProps} />
    </div>
  );
}
