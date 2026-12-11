/** A plain-text snapshot of what the extension knows, for pasting into a bug report. */
import { HOOK_ATTR } from '../../shared/protocol';
import { counters, recentLog } from '../log';
import { SEL } from '../selectors';
import { describeResponse, describeShape } from '../timeline/parse';
import type { Ui } from './context';
import { domReport } from './domReport';

export function debugReport(ui: Pick<Ui, 'store' | 'driver' | 'seen' | 'settings' | 'xposed'>): string {
  const now = Date.now();
  const d = ui.driver;
  const t = (ms: number) => new Date(ms).toLocaleTimeString();
  const lines: string[] = [];
  lines.push(`NeoTwitter ${browser.runtime.getManifest().version} · ${navigator.userAgent}`);
  lines.push(`page: ${location.pathname} · page hook: ${document.documentElement.hasAttribute(HOOK_ATTR) ? 'active' : 'MISSING'}`);
  lines.push(
    `X's own page: ${document.querySelectorAll(`${SEL.primaryColumn} ${SEL.cell}`).length} cells, ${
      document.querySelectorAll(`${SEL.primaryColumn} ${SEL.tweet}`).length
    } posts rendered · tabs in DOM: ${document.querySelectorAll(SEL.homeTabs).length} (anywhere in main: ${
      document.querySelectorAll(SEL.homeTabsLoose).length
    })`,
  );
  lines.push(`requests: ${Object.entries(counters).map(([k, v]) => `${k}=${v}`).join(' ') || 'none'}`);
  lines.push(`timeline responses: ${d.captures} · last error: ${d.lastError ?? 'none'}`);
  lines.push(
    `loading: ${d.gate.paused(now) ? `paused until ${t(d.gate.pausedUntil)} (${d.gate.pauseReason})` : d.gate.waitingForUser(now) ? 'waiting for scroll' : 'ok'}`,
  );
  lines.push(`showing: ${d.activeFeed ?? 'none'} · tabs: ${d.tabs.map((x) => `${x.label}→${x.key}${x.selected ? '*' : ''}`).join(', ') || 'none'}`);
  for (const f of ui.store.feeds.values()) {
    lines.push(
      `feed ${f.key}: ${ui.store.itemCount(f.key)} posts in ${f.segments.length} segments, ${f.pending.length} pending, ${f.segments.reduce(
        (n, s) => n + s.seenKeys.size,
        0,
      )} folded as seen, bottom cursor ${f.bottomCursor ? 'yes' : 'no'}`,
    );
  }
  lines.push(`seen ids stored: ${ui.seen.size} · seen mode: ${ui.settings.seenMode}`);
  lines.push(
    `X-Posed: ${ui.xposed.present ? 'detected' : 'not detected'}${ui.settings.xposed ? '' : ' (turned off in options)'} · ${ui.xposed.mirrorCount} posts handed over · ${ui.xposed.verdictCount} verdicts`,
  );
  lines.push('last response fields (names only):');
  for (const l of (d.lastJson ? describeShape(d.lastJson) : 'none yet').split('\n')) lines.push(`  ${l}`);
  if (d.lastJson) lines.push(`last response layout: ${describeResponse(d.lastJson)}`);
  try {
    lines.push(...domReport());
  } catch (err) {
    lines.push(`page structure: failed (${(err as Error).message})`);
  }
  lines.push('log:');
  for (const e of recentLog().slice(-60)) lines.push(`  ${t(e.at)} ${e.kind} ${e.msg}`);
  return lines.join('\n');
}

/** Copies the report; returns false if the clipboard refused. */
export async function copyReport(ui: Pick<Ui, 'store' | 'driver' | 'seen' | 'settings' | 'xposed'>): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(debugReport(ui));
    return true;
  } catch {
    return false;
  }
}
