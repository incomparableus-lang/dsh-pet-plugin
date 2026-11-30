window.__ModuleLoader__.load({
  id: '@local/pet',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'pet';
    const DICT = {
      en: {
        'meta.title': 'Adjutant',
        'meta.description': 'A small companion in the sidebar: loop videos that follow the conversation state; drag the card anywhere.',
        'state.idle': 'Adjutant: idle',
        'state.waiting': 'Adjutant: waiting for you',
        'state.thinking': 'Adjutant: thinking',
        'state.tool': 'Adjutant: running a tool',
        'state.done': 'Adjutant: done',
        'state.error': 'Adjutant: something went wrong',
        'state.sleep': 'Adjutant: sleeping',
        'video.unavailable': 'video not found',
        'hint.drag': 'Drag to move',
      },
      ru: {
        'meta.title': 'Адъютант',
        'meta.description': 'Небольшой спутник в боковой колонке: видеоролики-петли, следующие за состоянием беседы; карточку можно двигать.',
        'state.idle': 'Адъютант: бездействует',
        'state.waiting': 'Адъютант: ждёт вас',
        'state.thinking': 'Адъютант: думает',
        'state.tool': 'Адъютант: выполняет инструмент',
        'state.done': 'Адъютант: готово',
        'state.error': 'Адъютант: что-то пошло не так',
        'state.sleep': 'Адъютант: спит',
        'video.unavailable': 'ролик не найден',
        'hint.drag': 'Тащите, чтобы переместить',
      },
    };

    const WAIT_MS = 8000;
    const SLEEP_MS = 10 * 60 * 1000;
    const DONE_MS = 3000;
    const CARD = 264;
    const POS_KEY = 'dsh.pet.pos';
    // Route the Host half of this plugin registers on the app origin to serve the
    // package's own video files, wherever the package happens to be installed.
    const ASSET_ROUTE = 'pet-assets/';
    // Built-in DSH plugin-asset route (`/plugins/@local/pet/assets/...`); only
    // image media types are served there in this DSH version, kept for forward
    // compatibility.
    const PACKAGE_ASSET_ROUTE = 'plugins/@local/pet/assets/';

    const ASSET_DIR = 'assets/';
    const ASSET_NAMES = {
      idle: 'loop_idle.mp4', waiting: 'loop_waiting.mp4', thinking: 'loop_thinking.mp4',
      tool: 'loop_tool.mp4', done: 'loop_done.mp4', error: 'loop_error.mp4', sleep: 'loop_sleep.mp4',
    };
    // Absolute Host directories whose files are reachable through the authenticated
    // `/api/file?path=` route. The plugin install directory differs per machine, so
    // every plausible location is probed; the first hit wins.
    const ABS_DIRS = [
      'C:\\Users\\TVbox\\.dsh\\profiles\\desktop\\node_modules\\@local\\pet\\assets\\',
      'C:\\Users\\TVbox\\Documents\\deepseek-harness\\default-workspace\\pet-plugin\\assets\\',
      'J:\\DSH\\pet-plugin\\assets\\',
      'C:\\Users\\aprio\\.dsh\\profiles\\desktop\\node_modules\\@local\\pet\\assets\\',
    ];

    function assetCandidates(kind) {
      const file = ASSET_NAMES[kind] || ASSET_NAMES.idle;
      const out = [];
      // 1. Route the Host half of this plugin registers on the app origin
      //    (document-relative, so a deployment path prefix is preserved).
      out.push(new URL(ASSET_ROUTE + file, location.href).href);
      // 2. Built-in DSH plugin-asset route (works today for images; kept for
      //    forward compatibility when video media types are served there).
      out.push(new URL(PACKAGE_ASSET_ROUTE + file, location.href).href);
      // 3. Relative bases: the module loader serves this bundle from the plugin
      //    package; the browser can only reach sibling assets if the server
      //    exposes the package directory (it does not, but probing is cheap).
      const bases = [];
      try {
        if (document.currentScript && document.currentScript.src) bases.push(new URL('.', document.currentScript.src));
      } catch (e) { /* ignore */ }
      try { bases.push(new URL('.', location.href)); } catch (e) { /* ignore */ }
      try { bases.push(new URL('node_modules/@local/pet/', location.href)); } catch (e) { /* ignore */ }
      try { bases.push(new URL('pet-plugin/', location.href)); } catch (e) { /* ignore */ }
      for (const base of bases) {
        try { out.push(new URL(ASSET_DIR + file, base).href); } catch (e) { /* ignore */ }
      }
      // 4. Authenticated absolute-file route for every known install location.
      if (typeof location !== 'undefined') {
        for (const dir of ABS_DIRS) {
          try { out.push(new URL('api/file?path=' + encodeURIComponent(dir.replace(/\\/g, '/') + file), location.href).href); } catch (e) { /* ignore */ }
        }
      }
      return out.length ? out : [''];
    }

    function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

    function readSavedPos() {
      try {
        const raw = localStorage.getItem(POS_KEY);
        if (!raw) return null;
        const p = JSON.parse(raw);
        if (p && typeof p.left === 'number' && typeof p.bottom === 'number' && isFinite(p.left) && isFinite(p.bottom)) return p;
      } catch (e) { /* ignore */ }
      return null;
    }

    function savePos(p) {
      try { localStorage.setItem(POS_KEY, JSON.stringify({ left: Math.round(p.left), bottom: Math.round(p.bottom) })); } catch (e) { /* ignore */ }
    }

    function defaultPos() {
      const wrap = document.querySelector('.dsh-pet-wrap');
      const rect = wrap ? wrap.getBoundingClientRect() : null;
      if (rect && rect.width > 0) {
        const left = Math.round(rect.left + rect.width / 2 - CARD / 2);
        const bottom = Math.max(8, Math.round(window.innerHeight - rect.bottom - CARD - 4));
        return { left: clamp(left, 8, Math.max(8, window.innerWidth - CARD - 8)), bottom: clamp(bottom, 8, Math.max(8, window.innerHeight - CARD - 8)) };
      }
      return { left: 8, bottom: 8 };
    }

    class PetStore {
      constructor() {
        this.kind = 'idle';
        this.tick = 0;
        this.attempt = 0;
        this.listeners = new Set();
        this.running = false;
        this.wasRunning = false;
        this.doneTimer = null;
        this.waitTimer = null;
        this.sleepTimer = null;
        this.activityAt = Date.now();
        this.disposed = false;
        this.probeDone = false;
        this.bound = this.onActivity.bind(this);
        if (typeof window !== 'undefined') {
          window.addEventListener('keydown', this.bound, { passive: true });
          window.addEventListener('mousedown', this.bound, { passive: true });
          window.addEventListener('pointerdown', this.bound, { passive: true });
          window.addEventListener('visibilitychange', this.bound, { passive: true });
        }
        this.ageLoop = setInterval(() => this.age(), 2000);
      }
      subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
      notify() { this.tick += 1; for (const l of this.listeners) try { l(); } catch (e) { /* ignore */ } }
      setKind(next) { if (next === this.kind) return; this.kind = next; this.notify(); }
      setProbeDone() { if (this.probeDone) return; this.probeDone = true; this.notify(); }
      onActivity() {
        this.activityAt = Date.now();
        if (this.kind !== 'thinking' && this.kind !== 'tool' && this.kind !== 'done' && this.kind !== 'error') this.setKind('waiting');
        this.armWait();
        this.armSleep();
      }
      armWait() {
        if (this.waitTimer !== null) clearTimeout(this.waitTimer);
        this.waitTimer = setTimeout(() => {
          this.waitTimer = null;
          if (this.kind === 'waiting' && !this.running) this.setKind('idle');
        }, WAIT_MS);
      }
      armSleep() {
        if (this.sleepTimer !== null) clearTimeout(this.sleepTimer);
        this.sleepTimer = setTimeout(() => {
          this.sleepTimer = null;
          const hidden = typeof document !== 'undefined' ? document.hidden : false;
          if (!this.running && (Date.now() - this.activityAt >= SLEEP_MS || hidden)) this.setKind('sleep');
        }, SLEEP_MS);
      }
      applySession(running, error, tooling) {
        this.running = running === true;
        if (error) { this.wasRunning = false; this.setKind('error'); return; }
        if (this.running) { this.wasRunning = true; this.setKind(tooling === true ? 'tool' : 'thinking'); return; }
        if (this.wasRunning) {
          this.wasRunning = false;
          this.setKind('done');
          if (this.doneTimer !== null) clearTimeout(this.doneTimer);
          this.doneTimer = setTimeout(() => { this.doneTimer = null; if (this.kind === 'done') this.setKind('idle'); }, DONE_MS);
          return;
        }
        if (this.kind === 'done' || this.kind === 'error' || this.kind === 'waiting' || this.kind === 'sleep') return;
        this.setKind('idle');
      }
      nextAttempt() { this.attempt += 1; this.notify(); }
      invalidateKind(kind) { delete provenSrc[kind]; this.notify(); }
      age() {
        if (this.disposed) return;
        const hidden = typeof document !== 'undefined' ? document.hidden : false;
        if (this.kind === 'sleep' && (Date.now() - this.activityAt < SLEEP_MS) && !hidden) this.setKind('idle');
        else if (this.kind === 'idle' && hidden) this.setKind('sleep');
      }
      dispose() {
        if (this.disposed) return;
        this.disposed = true;
        if (this.doneTimer !== null) clearTimeout(this.doneTimer);
        if (this.waitTimer !== null) clearTimeout(this.waitTimer);
        if (this.sleepTimer !== null) clearTimeout(this.sleepTimer);
        if (this.ageLoop !== null) clearInterval(this.ageLoop);
        if (typeof window !== 'undefined') {
          window.removeEventListener('keydown', this.bound);
          window.removeEventListener('mousedown', this.bound);
          window.removeEventListener('pointerdown', this.bound);
          window.removeEventListener('visibilitychange', this.bound);
        }
      }
    }

    function subscribeSessions(ctx, store) {
      let sessions = null;
      try { sessions = ctx.get('sessions'); } catch (e) { sessions = null; }
      if (!sessions) return () => {};
      let list = null;
      try { list = sessions.list; } catch (e) { list = null; }
      if (!list || typeof list.getSnapshot !== 'function' || typeof list.subscribe !== 'function') return () => {};
      let lastUnsub = null;
      const read = () => {
        try {
          const snap = list.getSnapshot();
          const byId = snap && snap.byId;
          if (!byId) return;
          let running = false;
          let tooling = false;
          let error = null;
          for (const id of Object.keys(byId)) {
            const s = byId[id];
            if (!s) continue;
            if (s.running === true || s.running === 'running') running = true;
            if (s.promptError) error = error || s.promptError;
            const turn = s.turn;
            if (turn) {
              if (turn.phase === 'running' || turn.phase === 'executing') running = true;
              if (turn.phase === 'tool') { running = true; tooling = true; }
            }
          }
          store.applySession(running, error, tooling);
        } catch (e) { /* ignore */ }
      };
      try { lastUnsub = list.subscribe(read); } catch (e) { return () => {}; }
      try { read(); } catch (e) { /* ignore */ }
      return () => { if (typeof lastUnsub === 'function') try { lastUnsub(); } catch (e) { /* ignore */ } };
    }

    const STYLE = `
.dsh-pet-wrap{display:block;width:0;height:0;overflow:visible;}
.dsh-pet-card{position:fixed;z-index:2147483000;width:${CARD}px;height:${CARD}px;cursor:grab;user-select:none;-webkit-user-select:none;touch-action:none;border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-specific-sidebar-fill,var(--dsw-surface-fill,#f5f5f7));border:var(--dsw-sidebar-paint-inset,3px) solid var(--dsw-specific-sidebar-tint,transparent);overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.10);}
.dsh-pet-card.dragging{cursor:grabbing;}
.dsh-pet-media{display:block;width:100%;height:100%;object-fit:cover;pointer-events:none;}
.dsh-pet-unavail{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--dsw-text-muted,#6b7280);background:color-mix(in srgb, var(--dsw-specific-sidebar-fill,#f5f5f7) 90%, transparent);padding:8px;text-align:center;box-sizing:border-box;pointer-events:none;}
`;

    const provenSrc = {};

    function Pet({ wide, store, t } = {}) {
      if (!wide) return null;
      const [, force] = React.useState(0);
      const [src, setSrc] = React.useState('');
      const [pos, setPos] = React.useState(readSavedPos());
      const [dragging, setDragging] = React.useState(false);
      const snap = { kind: store.kind, attempt: store.attempt };
      const dragRef = React.useRef({ active: false, startX: 0, startY: 0, startLeft: 0, startBottom: 0 });
      const posRef = React.useRef(pos);
      posRef.current = pos;

      React.useEffect(() => {
        if (pos !== null) return;
        let cancelled = false;
        let frame = 0;
        const settle = () => { if (!cancelled) setPos(defaultPos()); };
        const tick = () => {
          if (cancelled) return;
          if (document.readyState === 'complete' || frame++ >= 15) settle();
          else requestAnimationFrame(tick);
        };
        tick();
        return () => { cancelled = true; };
      }, [pos]);

      React.useEffect(() => store.subscribe(() => force(x => x + 1)), [store]);

      const retryRef = React.useRef(null);
      const lastProbeRef = React.useRef(0);
      React.useEffect(() => {
        if (typeof store.nextAttempt !== 'function') return;
        let cancelled = false;
        const kind = snap.kind;
        if (provenSrc[kind]) {
          if (!cancelled) setSrc(provenSrc[kind]);
          return () => { cancelled = true; };
        }
        let passStart = Date.now();
        const settleOk = (url) => { if (cancelled) return; provenSrc[kind] = url; setSrc(url); };
        const scheduleRetry = () => {
          if (retryRef.current !== null) clearTimeout(retryRef.current);
          retryRef.current = setTimeout(() => { retryRef.current = null; if (!cancelled) store.nextAttempt(); }, 30000);
        };
        const tryHead = (url) => fetch(url, { method: 'HEAD', credentials: 'same-origin' })
          .then(r => { if (!cancelled && r.ok) settleOk(url); return Boolean(r && r.ok); })
          .catch(() => false);
        const tryGet = (url) => fetch(url, { method: 'GET', credentials: 'same-origin' })
          .then(r => { if (!cancelled && r.ok) settleOk(url); return Boolean(r && r.ok); })
          .catch(() => false);
        const attempt = (i, warnOnEmpty) => {
          if (cancelled || i >= candidates.length) {
            if (!cancelled) {
              if (warnOnEmpty) console.warn('[pet] no usable video base for ' + kind + ':', candidates);
              store.setProbeDone();
            }
            if (!cancelled) scheduleRetry();
            return;
          }
          const url = candidates[i];
          (typeof document !== 'undefined' && document.createElement('video').canPlayType ? tryHead(url) : Promise.resolve(false))
            .then(ok => (ok ? null : tryGet(url)))
            .then(ok => { if (!cancelled && !ok) attempt(i + 1, warnOnEmpty); });
        };
        const candidates = assetCandidates(kind);
        const probeNow = Date.now();
        if (probeNow - lastProbeRef.current < 8000) {
          if (!cancelled) {
            store.setProbeDone();
            scheduleRetry();
          }
          return () => { cancelled = true; };
        }
        lastProbeRef.current = probeNow;
        attempt(0, true);
        return () => {
          cancelled = true;
          if (retryRef.current !== null) { clearTimeout(retryRef.current); retryRef.current = null; }
        };
      }, [snap.kind, snap.attempt]);

      const startDrag = React.useCallback((e) => {
        if (e && typeof e.button === 'number' && e.button !== 0) return;
        const p = posRef.current || defaultPos();
        dragRef.current = { active: true, startX: e ? e.clientX : 0, startY: e ? e.clientY : 0, startLeft: p.left, startBottom: p.bottom };
        setDragging(true);
        try { if (e && typeof e.currentTarget.setPointerCapture === 'function') e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }, []);

      React.useEffect(() => {
        if (!dragging) return;
        const move = (e) => {
          const d = dragRef.current;
          if (!d || !d.active) return;
          const innerW = window.innerWidth, innerH = window.innerHeight;
          const nextLeft = clamp(d.startLeft + (e.clientX - d.startX), 8, Math.max(8, innerW - CARD - 8));
          const nextBottom = clamp(d.startBottom + (d.startY - e.clientY), 8, Math.max(8, innerH - CARD - 8));
          setPos({ left: nextLeft, bottom: nextBottom });
        };
        const up = () => {
          dragRef.current.active = false;
          setDragging(false);
          const p = posRef.current || defaultPos();
          savePos(p);
          try {
            const el = document.querySelector('.dsh-pet-card');
            if (el && typeof el.releasePointerCapture === 'function') el.releasePointerCapture && el.releasePointerCapture(document.activeElement && null);
          } catch (err) { /* ignore */ }
        };
        window.addEventListener('pointermove', move, { passive: true });
        window.addEventListener('pointerup', up, { passive: true });
        return () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          dragRef.current.active = false;
        };
      }, [dragging]);

      const label = typeof t === 'function' ? t : (id) => (DICT.ru[id] || DICT.en[id] || id);
      const styleTag = React.useMemo(() => h('style', { dangerouslySetInnerHTML: { __html: STYLE } }), []);
      const videoRef = React.useRef(null);
      React.useEffect(() => {
        const el = videoRef.current;
        if (!el) return;
        const same = typeof el.currentSrc === 'string' && src && (el.src === src || el.currentSrc === src);
        if (src && !same) { el.src = src; el.load(); }
        if (src) {
          const p = el.play();
          if (p && typeof p.catch === 'function') p.catch(() => { /* muted autoplay guard */ });
        }
      }, [src]);
      const posStyle = pos ? { left: Math.round(pos.left) + 'px', bottom: Math.round(pos.bottom) + 'px' } : { visibility: 'hidden' };
      const unavail = src === '' && store.probeDone
        ? h('div', { className: 'dsh-pet-unavail', title: label('video.unavailable') }, label('video.unavailable'))
        : null;
      const videoEl = h('video', {
        ref: videoRef,
        className: 'dsh-pet-media',
        muted: true,
        playsInline: true,
        loop: snap.kind !== 'done',
        autoPlay: true,
        preload: 'auto',
        onError: () => { store.invalidateKind(snap.kind); store.nextAttempt(); },
      });
      return h('div', { className: 'dsh-pet-wrap' },
        styleTag,
        h('div', {
          className: 'dsh-pet-card' + (dragging ? ' dragging' : ''),
          role: 'img',
          'aria-label': label('hint.drag'),
          title: label('hint.drag'),
          style: posStyle,
          onPointerDown: startDrag,
        },
          videoEl,
          unavail));
    }

    return {
      inject: ['slots', 'sessions', 'locale'],
      apply(ctx) {
        const store = new PetStore();
        try { ctx.locale.register(NS, DICT); } catch (e) { /* ignore */ }
        const unsubSessions = subscribeSessions(ctx, store);
        const t = (id) => {
          try { return ctx.locale.t(NS, id); } catch (e) { return DICT.ru[id] || DICT.en[id] || id; }
        };
        const slotUnsub = ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'pet',
          order: 0,
          locale: NS,
          inject: () => ({ store: store, t: t }),
        }, Pet));
        return () => {
          store.dispose();
          try { if (typeof unsubSessions === 'function') unsubSessions(); } catch (e) { /* ignore */ }
          try { if (typeof slotUnsub === 'function') slotUnsub(); } catch (e) { /* ignore */ }
        };
      },
    };
  },
});