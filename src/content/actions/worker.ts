/**
 * Like / repost / bookmark from grid cards, performed by X's own UI.
 *
 * A hidden x.com iframe (booted once, on first use) navigates to the post and clicks
 * X's real button, so X's own code sends the request with valid headers. The card
 * updates optimistically; on failure it reverts.
 */
import { FRAME_SANDBOX, WORKER_NAME, decodeMsg, encodeMsg, type ActionKind } from '../../shared/frames';
import { log } from '../log';

interface Job {
  reqId: number;
  kind: ActionKind;
  id: string;
  value: boolean;
  resolve: () => void;
  reject: (e: Error) => void;
}

const JOB_TIMEOUT = 15_000;
const IDLE_TEARDOWN = 3 * 60_000;

export class ActionWorker {
  private frame: HTMLIFrameElement | null = null;
  private ready = false;
  private queue: Job[] = [];
  private current: (Job & { timer: ReturnType<typeof setTimeout> }) | null = null;
  private seq = 1;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    window.addEventListener('message', (e) => {
      if (!this.frame || e.source !== this.frame.contentWindow) return;
      const msg = decodeMsg(e.data);
      if (!msg) return;
      if (msg.neo === 'worker-ready') {
        this.ready = true;
        log('worker', 'ready');
        this.pump();
      } else if (msg.neo === 'worker-result' && this.current && msg.reqId === this.current.reqId) {
        const job = this.current;
        clearTimeout(job.timer);
        this.current = null;
        if (msg.ok) job.resolve();
        else job.reject(new Error(msg.error ?? 'failed'));
        log('worker', `${job.kind}=${job.value} ${job.id}: ${msg.ok ? 'ok' : msg.error}`);
        this.pump();
      }
    });
  }

  run(kind: ActionKind, id: string, value: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      this.queue.push({ reqId: this.seq++, kind, id, value, resolve, reject });
      this.ensureFrame(id);
      this.pump();
    });
  }

  private ensureFrame(firstId: string) {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.teardown(), IDLE_TEARDOWN);
    if (this.frame) return;
    const f = document.createElement('iframe');
    f.name = WORKER_NAME;
    f.src = `/i/status/${firstId}`;
    f.setAttribute('sandbox', FRAME_SANDBOX);
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    // Rendered (so X isn't throttled) but invisible and click-through.
    f.style.cssText =
      'position:fixed;left:0;top:0;width:700px;height:900px;border:0;opacity:0;pointer-events:none;z-index:-1;';
    document.body.appendChild(f);
    this.frame = f;
    this.ready = false;
    log('worker', 'booting');
  }

  private teardown() {
    if (this.current || this.queue.length) return;
    this.frame?.remove();
    this.frame = null;
    this.ready = false;
  }

  private pump() {
    if (!this.ready || this.current || !this.frame?.contentWindow) return;
    const job = this.queue.shift();
    if (!job) return;
    const timer = setTimeout(() => {
      if (this.current?.reqId !== job.reqId) return;
      this.current = null;
      job.reject(new Error('timeout'));
      log('worker', `${job.kind} ${job.id}: timeout`);
      this.pump();
    }, JOB_TIMEOUT);
    this.current = { ...job, timer };
    this.frame.contentWindow.postMessage(
      encodeMsg({ neo: 'worker-action', reqId: job.reqId, kind: job.kind, id: job.id, value: job.value }),
      location.origin,
    );
  }
}
