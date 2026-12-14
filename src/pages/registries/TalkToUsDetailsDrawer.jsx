import { useEffect, useId, useRef } from "react";
import "./talkToUsRegister.css";

export default function TalkToUsDetailsDrawer({ eyebrow, title, close, fallbackFocusId, className = "", children }) {
  const titleId = useId();
  const dialog = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element.showModal();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) previous.focus();
      else document.getElementById(fallbackFocusId)?.focus();
    };
  }, [fallbackFocusId]);

  return (
    <dialog ref={dialog} className={"talk-to-us-records talk-to-us-management drawer " + className} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
      }}>
      <header className="drawerhead">
        <div className="spacer"><div className="eyebrow">{eyebrow}</div><h2 id={titleId}>{title}</h2></div>
        <button className="iconbtn" type="button" aria-label="Close details" onClick={close}>✕</button>
      </header>
      <div className="drawerbody">{children}</div>
    </dialog>
  );
}
