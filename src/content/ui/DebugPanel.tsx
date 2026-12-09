import { useState } from 'preact/hooks';
import { counters, onLog, recentLog } from '../log';
import { useSubscription, useUi } from './context';
import { saveSnapshot } from './domReport';
import { copyReport, debugReport } from './report';

export function DebugPanel({ onClose }: { onClose: () => void }) {
  const ui = useUi();
  useSubscription(onLog);
  useSubscription(ui.store.subscribe.bind(ui.store));
  const feeds = [...ui.store.feeds.values()];
  const [reportText, setReportText] = useState<string | null>(null);
  const copy = () => void copyReport(ui).then((ok) => (ok ? ui.toast('Debug report copied') : setReportText(debugReport(ui))));
  return (
    <div class="debug">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
        <b>NeoTwitter debug</b>
        <span>
          <button onClick={copy}>Copy report</button>{' '}
          <button onClick={() => ui.toast(`Saved ${saveSnapshot()} to Downloads`)} title="Save X's page structure as a file">
            Save snapshot
          </button>{' '}
          <button onClick={onClose}>✕</button>
        </span>
      </div>
      {reportText && <textarea class="report" readOnly value={reportText} ref={(el) => el?.select()} />}
      <h4>captured requests</h4>
      <div class="row">
        {Object.entries(counters)
          .map(([k, v]) => `${k}=${v}`)
          .join('  ') || 'none yet'}
      </div>
      <h4>feeds (active: {ui.driver.activeFeed ?? '—'})</h4>
      {feeds.map((f) => (
        <div class="row" key={f.key}>
          <span class="k">{f.key}</span> segments={f.segments.length} items={ui.store.itemCount(f.key)} pending={f.pending.length} seenHidden=
          {f.segments.reduce((n, s) => n + s.seenKeys.size, 0)} bottomCursor={f.bottomCursor ? 'yes' : 'no'}
        </div>
      ))}
      <div class="row">tabs: {ui.driver.tabs.map((t) => `${t.label}→${t.key}${t.selected ? '*' : ''}`).join(', ') || '—'}</div>
      <div class="row">seen ids stored: {ui.seen.size}</div>
      {ui.driver.lastError && <div class="row">last error: {ui.driver.lastError}</div>}
      <h4>log</h4>
      {[...recentLog()]
        .slice(-40)
        .reverse()
        .map((e, i) => (
          <div class="row" key={i}>
            {new Date(e.at).toLocaleTimeString()} <span class="k">{e.kind}</span> {e.msg}
          </div>
        ))}
    </div>
  );
}
