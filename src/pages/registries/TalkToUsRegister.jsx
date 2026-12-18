import { useEffect, useRef, useState } from "react";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { useNavigate, useSearchParams } from "react-router-dom";
import DataActionButton from "../../components/table/DataActionButton";
import IrepsTable from "../../components/table/IrepsTable";
import { filterIrepsTableRows } from "../../components/table/irepsTableModel";
import { Empty, Icon, Metric } from "./TalkToUsManagementParts";
import { enquiryDate } from "./talkToUsReporting";
import { db } from "../../firebase";
import { formatSastDateTime } from "../../utils/formatSastDateTime";
import TalkToUsEnquiryDrawer from "./TalkToUsEnquiryDrawer";
import "./talkToUsRegister.css";

const contentOptions = ["With voice clip", "Without voice clip", "Text only", "Voice only", "Text + voice", "Contact only"];

function contentKind(item) {
  if (item.voiceClip) return item.message ? "Text + voice" : "Voice only";
  return item.message ? "Text only" : "Contact only";
}

function PushDeliveryDialog({ enquiryId, close }) {
  const modal = useRef(null);
  const [devices, setDevices] = useState([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!modal.current.open) modal.current.showModal();
    const source = collection(db, "talk_to_us_push_deliveries", enquiryId, "devices");
    return onSnapshot(query(source, orderBy("deliveredAt")), { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      setDevices(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id })));
      setError(false);
    }, () => setError(true));
  }, [enquiryId]);

  return <dialog ref={modal} className="talk-to-us-delivery-dialog" aria-labelledby="push-delivery-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id="push-delivery-title">Push delivery</h2>
    {error ? <p role="alert">Could not load delivery details.</p> : <table>
      <thead><tr><th scope="col">Mobile number</th><th scope="col">Delivered at (SAST)</th></tr></thead>
      <tbody>{devices.map(device => <tr key={device.id}>
        <td>{device.mobileNumber}</td><td>{formatSastDateTime(device.deliveredAt)}</td>
      </tr>)}</tbody>
    </table>}
    <div className="talk-to-us-delivery-actions"><button className="btn" type="button" onClick={close}>Close</button></div>
  </dialog>;
}

export default function TalkToUsRegister({ rows, error, alerts, reasons, enquiryLink, deliveries }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({});
  const [deliveryEnquiry, setDeliveryEnquiry] = useState(null);
  const selected = params.get("enquiry");

  const alertsByEnquiry = new Map(alerts?.map(alert => [alert.enquiryId, alert]));
  const alertStatus = row => alertsByEnquiry.has(row.id) ? "Recorded" : "NAv";
  const deliveryCounts = new Map(deliveries?.rows?.map(row => [row.id, row.count]));
  const deliveryCount = row => deliveryCounts.get(row.id) ?? 0;
  const updatedAt = row => row.updatedAt ?? row.receivedAt;
  const columns = [
    { key: "id", label: "ID", filter: "text", value: row => row.id,
      render: row => <DataActionButton haspopup="dialog" onClick={() => navigate(enquiryLink(row.id))}>{row.id}</DataActionButton> },
    { key: "person", label: "Visitor / organisation", filter: "text",
      value: row => [row.name, row.surname, row.organisation].join(" "),
      sortValue: row => [row.name, row.surname].join(" "),
      render: row => <div className="enquiry-visitor"><strong>{row.name} {row.surname}</strong><small>{row.organisation}</small></div> },
    { key: "reason", label: "Enquiry reason", filter: "select", filterOptions: Object.values(reasons),
      value: row => reasons[row.reasonCode] ?? "NAv" },
    { key: "referralSource", label: "Where did u hear about us", filter: "text", sortEmptyLast: true,
      value: row => row.referralSource ?? "",
      render: row => row.referralSource || "NAv",
      minWidth: 175, maxWidth: 290, cellStyle: { whiteSpace: "normal", overflowWrap: "anywhere" } },
    { key: "content", label: "Message / voice", filter: "select", filterOptions: contentOptions, value: contentKind,
      filterValues: row => [contentKind(row), row.voiceClip ? "With voice clip" : "Without voice clip"],
      render: row => <><Icon name={row.voiceClip ? "mic" : "mail"} /> {contentKind(row)}</> },
    { key: "alerts", label: "Alerts", filter: "select", filterOptions: ["Recorded", "NAv"], value: alertStatus,
      render: row => <span className={alertsByEnquiry.has(row.id) ? "status ok" : "status"}>{alertStatus(row)}</span> },
    ...(deliveries ? [{
      key: "pushDelivery", label: "Push delivery", sortable: true, value: deliveryCount,
      render: row => {
        if (deliveries.error) return null;
        const count = deliveryCount(row);
        return count > 0
          ? <DataActionButton haspopup="dialog" onClick={() => setDeliveryEnquiry(row.id)}>{count}</DataActionButton>
          : <span>0</span>;
      },
    }] : []),
    { key: "updated", label: "Last updated", filter: "date", sortEmptyLast: true,
      value: row => updatedAt(row)?.toMillis(),
      sortValue: row => updatedAt(row)?.toMillis(),
      render: row => enquiryDate(updatedAt(row)) },
  ];
  const tableRows = rows?.map(row => ({ ...row, lastUpdatedMs: updatedAt(row)?.toMillis() }));
  const matches = tableRows && filterIrepsTableRows(tableRows, columns, { filters });

  function closeDrawer() {
    const next = new URLSearchParams(params);
    next.delete("enquiry");
    setParams(next, { replace: true });
  }

  return (
    <div className="talk-to-us-register talk-to-us-records talk-to-us-management">
      <header className="header"><div>
        <h1 tabIndex={-1} id="enquiry-register-title">Enquiry Register</h1>
        <p>Review accepted enquiries and their submitted details in one protected register.</p>
      </div></header>
      <div className="notice"><Icon name="info" /><span>Accepted enquiries supplied by Firestore. In-app alert records are scoped to the signed-in recipient.</span></div>
      <div className="grid3">
        <Metric label="Accepted enquiries" icon="inbox" source="All matching enquiries" value={matches?.length} teal />
        <Metric label="With voice clip" icon="mic" source="Included in matching enquiries" value={matches?.filter(row => row.voiceClip).length} teal />
        <Metric label="Contact only" icon="mail" source="Neither message nor clip supplied" value={matches?.filter(row => contentKind(row) === "Contact only").length} />
      </div>
      {deliveries?.error && <p role="alert">Could not load push delivery counts.</p>}
      {error ? <div role="alert"><Empty title="Enquiry register unavailable" icon="inbox">The enquiry register could not be loaded.</Empty></div> :
        <IrepsTable
          title="Submitted enquiries"
          columns={columns}
          rows={tableRows ?? []}
          filteredRows={matches}
          filters={filters}
          onFiltersChange={setFilters}
          loading={!rows || Boolean(deliveries && !deliveries.rows && !deliveries.error)}
          loadingText="Loading enquiries…"
          showLoadingSpinner
          showDownloads={false}
          emptyText="No enquiries match the current filters."
        />}
      <div className="notice register-note"><Icon name="info" /> Each enquiry is counted once. Opening details does not mark it answered or change its handling history.</div>
      {deliveries && deliveryEnquiry &&
        <PushDeliveryDialog key={deliveryEnquiry} enquiryId={deliveryEnquiry} close={() => setDeliveryEnquiry(null)} />}
      {selected && /^[a-z0-9]{20}$/iu.test(selected) &&
        <TalkToUsEnquiryDrawer key={selected} id={selected} reasons={reasons} alert={alertsByEnquiry.get(selected)} close={closeDrawer} />}
    </div>
  );
}
