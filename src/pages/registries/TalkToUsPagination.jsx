import { IREPS_TABLE_PAGE_SIZES } from "../../components/table/irepsTableModel";
import { formatNumber } from "./talkToUsReporting";

export default function TalkToUsPagination({ count, current, size, setSize, setPage, position = "bottom", pagerRef }) {
  const { page, totalPages } = current;
  return (
    <div ref={pagerRef} className={pagerRef ? "pagination table-controls" : "pagination"}>
      <span className="row-count">Showing {(page - 1) * size + 1}–{Math.min(page * size, count)} of {formatNumber.format(count)} rows</span>
      <div className="pager-right">
        <label>Rows per page
          <select value={size} onChange={event => setSize(Number(event.target.value))} aria-label={"Rows per page (" + position + ")"}>
            {IREPS_TABLE_PAGE_SIZES.map(option => <option key={option}>{option}</option>)}
          </select>
        </label>
        <div className="page-buttons">
          <button className="btn" type="button" disabled={page === 1} onClick={() => setPage(1)}>First</button>
          <button className="btn" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {totalPages}</span>
          <button className="btn" type="button" disabled={page === totalPages} onClick={() => setPage(page + 1)}>Next</button>
          <button className="btn" type="button" disabled={page === totalPages} onClick={() => setPage(totalPages)}>Last</button>
        </div>
      </div>
    </div>
  );
}
