// GTex test farm dashboard. All data comes from /api/* (server functions); the browser holds only
// your dashboard passcode, in this browser's local storage.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-IN') : '–');
  const ist = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
  let KEY = localStorage.getItem('farm.key') || '';
  let S = null;

  async function api(path, opts = {}) {
    const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-dash-key': KEY, ...(opts.headers || {}) } });
    if (r.status === 401) {
      lock('Wrong passcode.');
      throw new Error('locked');
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
    return j;
  }
  const act = (body) => api('/api/action', { method: 'POST', body: JSON.stringify(body) });

  function lock(msg) {
    $('app').hidden = true;
    $('gate').hidden = false;
    $('gateErr').textContent = msg || '';
  }
  $('gateForm').onsubmit = (e) => {
    e.preventDefault();
    KEY = $('gateKey').value;
    localStorage.setItem('farm.key', KEY);
    start();
  };

  // ---- navigation ----
  const ic = {
    overview: '<path d="M3 13h4v7H3zM10 4h4v16h-4zM17 9h4v11h-4z"/>',
    phones: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    features: '<path d="M4 12l5 5L20 6"/>',
    calls: '<path d="M5 4h4l2 5-3 2a11 11 0 005 5l2-3 5 2v4a2 2 0 01-2 2A17 17 0 013 6a2 2 0 012-2"/>',
    versions: '<path d="M4 6h16M4 12h10M4 18h6"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1l2-1.6-2-3.4-2.4 1a7 7 0 00-1.7-1L14.5 3h-5l-.3 2.6a7 7 0 00-1.7 1l-2.4-1-2 3.4L5.1 11a7 7 0 000 2l-2 1.6 2 3.4 2.4-1a7 7 0 001.7 1l.3 2.6h5l.3-2.6a7 7 0 001.7-1l2.4 1 2-3.4-2-1.6a7 7 0 00.1-1z"/>',
  };
  const views = Object.keys(ic);
  $('nav').insertAdjacentHTML(
    'beforeend',
    views.map((v) => `<a href="#${v}" data-v="${v}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ic[v]}</svg>${v[0].toUpperCase() + v.slice(1)}</a>`).join('') +
      '<div class="foot">GTex · test server only</div>',
  );
  function route() {
    const h = location.hash.slice(1);
    const v = views.includes(h) ? h : 'overview';
    views.forEach((x) => $('v-' + x).classList.toggle('on', x === v));
    document.querySelectorAll('aside a').forEach((a) => a.classList.toggle('on', a.dataset.v === v));
    if (v === 'overview') draw();
    if (v === 'settings') loadLimits();
    if (v === 'features') loadFeatures();
  }
  addEventListener('hashchange', route);

  // ---- confirm dialog ----
  const dlg = $('dlg');
  let onOk = null;
  const ask = (t, d, b, fn) => {
    $('dt').textContent = t;
    $('dd').textContent = d;
    $('dok').textContent = b;
    onOk = fn;
    dlg.showModal();
  };
  $('dno').onclick = () => dlg.close();
  $('dok').onclick = async () => {
    dlg.close();
    try {
      await onOk?.();
    } catch (e) {
      toast(e.message);
    }
    refresh();
  };
  const toast = (m) => {
    $('state').textContent = m;
  };

  // ---- overview ----
  const meter = (l, v, t) => `<div class="m"><div class="t"><span>${esc(l)}</span><span class="mut">${esc(t)}</span></div><div class="b"><i class="${v > 85 ? 'w' : ''}" style="width:${Math.max(0, Math.min(100, v || 0))}%"></i></div></div>`;
  let lastLoad = null;

  function render() {
    const s = S;
    const killed = s.status?.killed === true;
    const running = Array.isArray(s.running) ? s.running : [];
    $('dot').className = 'dot ' + (killed ? 'off' : running.length ? 'live' : '');
    $('state').textContent = killed ? 'Kill switch on' : running.length ? `${running[0].name} running` : s.up ? 'Idle' : 'Test server off';
    $('quiet').textContent = `Quiet ${s.quiet.from}–${s.quiet.to} IST${s.quiet.now ? ' · now' : ''}`;
    $('kill').textContent = killed ? 'Turn test traffic on' : 'Kill switch';
    $('heavy').textContent = s.queued?.at ? 'Heavy run queued' : 'Run heavy test';
    $('heavy').disabled = killed;
    $('smoke').disabled = killed || !s.up;

    const srv = s.server || {};
    $('srvState').textContent = `gtex-test · ${srv.state || 'unknown'}`;
    const m = s.metrics && !s.metrics.error ? s.metrics : null;
    $('srv').innerHTML = m
      ? [
          ['CPU', m.cpuPercent, `${m.cpuPercent}%`],
          ['RAM', m.memPercent, `${m.memPercent}%`],
          ['Server delay p99', Math.min(100, (m.eventLoopP99Ms / 1000) * 100), `${m.eventLoopP99Ms} ms`],
          ['Live connections', Math.min(100, (m.connections / 15000) * 100), fmt(m.connections)],
          ['Database waiting', m.pg?.waiting ? 100 : 0, `${m.pg?.waiting ?? 0} waiting`],
        ]
          .map((r) => meter(...r))
          .join('')
      : `<p class="mut sm">${s.up ? 'No numbers yet.' : 'The test server is off or not answering. Press Start.'}</p>`;

    const runs = Array.isArray(s.runs) ? s.runs : [];
    const load = runs.find((r) => r.kind === 'load');
    $('ovTitle').textContent = load ? `Last load run: ${load.result}` : 'No load run yet';
    $('vu').textContent = fmt(load?.maxUsers ?? 0);
    $('vuNote').textContent = load ? `${ist(load.at)} · p95 ${load.p95 ?? '–'} ms · ${load.errorRate ?? '–'}% errors` : '';
    $('kpis').innerHTML = [
      ['p95 message time', load?.p95 != null ? `${load.p95} ms` : '–'],
      ['Error rate', load?.errorRate != null ? `${load.errorRate}%` : '–'],
      ['Break point', load?.breakPoint ? `${fmt(load.breakPoint)} users` : 'not reached'],
      ['Breaks first', load?.breaksFirst || '–'],
    ]
      .map(([a, b]) => `<div class="card stat"><p class="mut sm">${esc(a)}</p><div class="v">${esc(b)}</div></div>`)
      .join('');
    $('runningCard').hidden = running.length === 0;
    $('running').innerHTML = running.map((r) => `<b>${esc(ist(r.started))}</b>  ${esc(r.name)} · ${esc(r.status)}`).join('\n');

    // history
    $('hist').innerHTML = runs.length
      ? runs
          .map(
            (r) =>
              `<tr data-id="${esc(r.runId)}" data-kind="${esc(r.kind)}" style="cursor:pointer"><td>${esc(ist(r.at))}</td><td>${esc(r.kind === 'devices' ? 'Phones' : r.profile)}</td><td>${esc(r.reason)}</td><td>${r.kind === 'devices' ? `${Number(r.passed) || 0}/${(Number(r.passed) || 0) + (Number(r.failed) || 0)} phones` : `${esc(fmt(Number(r.maxUsers) || 0))} users`}</td><td>${esc(r.result)}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="5" class="mut">No runs yet.</td></tr>';

    // versions
    const byVer = new Map();
    for (const r of runs.filter((x) => x.kind === 'load' && x.p95 != null)) if (!byVer.has(r.appVersion)) byVer.set(r.appVersion, r.p95);
    const worst = Math.max(1, ...byVer.values());
    $('ver').innerHTML = byVer.size ? [...byVer].map(([v, p]) => meter(v, (p / worst) * 100, `${p} ms`)).join('') : '<p class="mut sm">No load runs yet.</p>';
    const heavy = runs.find((r) => r.kind === 'load' && r.profile === 'steps');
    $('brk').textContent = heavy ? `${ist(heavy.at)}  ${heavy.breaksFirst ? `${heavy.breaksFirst} at about ${fmt(heavy.breakPoint)} users` : `Nothing broke up to ${fmt(heavy.maxUsers)} users`}` : 'No heavy run yet.';
    if (load && (!lastLoad || lastLoad.runId !== load.runId)) {
      lastLoad = load;
      api(`/api/report?id=${load.runId}&kind=load`).then((r) => {
        timeline = r.timeline || [];
        draw();
      }, () => undefined);
    }
  }

  // ---- chart ----
  let timeline = [];
  const ch = $('ch');
  function draw() {
    const w = ch.clientWidth;
    const h = 200;
    if (!w) return;
    const acc = getComputedStyle(document.body).getPropertyValue('--acc');
    const ink = getComputedStyle(document.body).getPropertyValue('--mut');
    ch.setAttribute('viewBox', `0 0 ${w} ${h}`);
    if (timeline.length < 2) {
      ch.innerHTML = `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" font-size="13" fill="${ink}">No run to show yet</text>`;
      return;
    }
    const pad = 8;
    const n = timeline.length;
    const maxU = Math.max(10, ...timeline.map((t) => t.vus || 0));
    const x = (i) => pad + (i * (w - 2 * pad)) / (n - 1);
    const y1 = (v) => h - 24 - (v / maxU) * (h - 50);
    const y2 = (v) => h - 24 - (v / 100) * (h - 50);
    const line = (f) => timeline.map((t, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + f(t).toFixed(1)).join('');
    ch.innerHTML = `<defs><linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${acc}" stop-opacity=".22"/><stop offset="1" stop-color="${acc}" stop-opacity="0"/></linearGradient></defs>
 <path d="${line((t) => y1(t.vus || 0))} L${x(n - 1)} ${h - 24} L${x(0)} ${h - 24}Z" fill="url(#gr)"/>
 <path d="${line((t) => y1(t.vus || 0))}" fill="none" stroke="${acc}" stroke-width="2"/>
 <path d="${line((t) => y2(t.cpu || 0))}" fill="none" stroke="${ink}" stroke-width="1.5" stroke-dasharray="4 4"/>
 <text x="${w - pad}" y="16" text-anchor="end" font-size="12" fill="${acc}">Users (max ${fmt(maxU)})</text>
 <text x="${w - pad}" y="32" text-anchor="end" font-size="12" fill="${ink}">Server CPU %</text>
 <text x="${pad}" y="${h - 4}" font-size="11" fill="${ink}">start</text><text x="${w - pad}" y="${h - 4}" font-size="11" fill="${ink}" text-anchor="end">${Math.round(timeline[n - 1].t / 60)} min</text>`;
  }
  new ResizeObserver(draw).observe(ch);

  // ---- phones ----
  const MAX = 20;
  let n = 20;
  let pick = null;
  let mode = '';
  let labels = [];
  function plan() {
    const kinds = ['android', 'web', 'iphone'].filter((k) => $('k-' + k).checked);
    if (!kinds.length) kinds.push('web');
    const out = [];
    const used = { android: 0, web: 0, iphone: 0 };
    const sizes = ['36-normal', '36-large', '36-small', '34-normal', '35-normal'];
    const webs = ['chrome-desktop', 'chrome-mobile', 'iphone-safari'];
    for (let i = 0; out.length < n && i < 200; i++) {
      const k = kinds[i % kinds.length];
      if (k === 'iphone' && used.iphone >= 5) {
        if (kinds.length === 1) break;
        continue;
      }
      const j = used[k]++;
      out.push(k === 'android' ? `android-${sizes[j % 5]}-${j}` : k === 'web' ? `web-${webs[j % 3]}-${j}` : `iphone-sim-${j}`);
    }
    return out;
  }
  function phones() {
    $('n').textContent = n;
    $('pre').innerHTML = [1, 10, 20, 50, 100].map((p) => `<button data-p="${p}" class="${p === n ? 'on' : ''}" ${p > MAX ? 'disabled title="Needs paid runners or cloud phones (phase 2)"' : ''}>${p}</button>`).join('');
    labels = plan();
    const wall = $('wall');
    wall.querySelectorAll('img').forEach((i) => i.src.startsWith('blob:') && URL.revokeObjectURL(i.src));
    wall.className = 'wall ' + mode;
    wall.innerHTML = labels
      .map((l) => `<button class="ph ${l === pick ? 'sel' : ''}" data-l="${esc(l)}" aria-label="${esc(l)}"><div class="fr"><img alt="" loading="lazy" data-src="/api/live?label=${encodeURIComponent(l)}"></div><span class="l">${esc(l)}</span></button>`)
      .join('');
    loadShots();
    if (pick) {
      $('live').innerHTML = `<div class="fr"><img alt="" id="bigshot"></div><div style="display:flex;flex-direction:column;gap:14px"><div><p class="mut sm">Newest screen, every second while a phone run is on</p><h2 style="font-size:22px;margin-top:4px">${esc(pick)}</h2></div></div>`;
      loadImg($('bigshot'), `/api/live?label=${encodeURIComponent(pick)}`);
    }
  }
  async function loadImg(img, url) {
    try {
      const r = await fetch(url, { headers: { 'x-dash-key': KEY }, cache: 'no-store' });
      img.parentElement?.classList.toggle('none', !r.ok);
      if (!r.ok) return;
      const old = img.src;
      img.src = URL.createObjectURL(await r.blob());
      if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    } catch {}
  }
  function loadShots() {
    if (mode !== 'm') document.querySelectorAll('#wall img[data-src]').forEach((img) => loadImg(img, img.dataset.src));
    if (pick && $('bigshot')) loadImg($('bigshot'), `/api/live?label=${encodeURIComponent(pick)}`);
  }
  // Screens: every second while a phone run is on (every 3 s for more than 6 phones, to stay inside
  // Vercel's free function calls), every 30 s otherwise. Only the pictures reload, not the grid.
  let lastShot = 0;
  const phoneRunOn = () => Array.isArray(S?.running) && S.running.some((r) => r.name === 'Device run');
  setInterval(() => {
    if ($('app').hidden || document.hidden || location.hash !== '#phones') return;
    const every = phoneRunOn() ? (labels.length > 6 ? 3000 : 1000) : 30000;
    if (Date.now() - lastShot < every) return;
    lastShot = Date.now();
    loadShots();
  }, 1000);
  $('minus').onclick = () => {
    n = Math.max(1, n - 1);
    phones();
  };
  $('plus').onclick = () => {
    n = Math.min(MAX, n + 1);
    phones();
  };
  $('pre').onclick = (e) => {
    const p = +e.target.dataset.p;
    if (p && p <= MAX) {
      n = p;
      phones();
    }
  };
  ['android', 'web', 'iphone'].forEach((k) => ($('k-' + k).onchange = phones));
  $('vw').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    mode = b.dataset.v;
    [...$('vw').children].forEach((x) => x.classList.toggle('on', x === b));
    phones();
  };
  $('wall').onclick = (e) => {
    const b = e.target.closest('.ph');
    if (b) {
      pick = b.dataset.l === pick ? null : b.dataset.l;
      phones();
    }
  };
  $('runDevices').onclick = () =>
    ask(`Run on ${n} phone${n > 1 ? 's' : ''}?`, 'Each phone signs in with its own test account on the test server, chats, and records screens and video. Free GitHub runners.', 'Start', async () => {
      await act({ do: 'devices', count: n, web: $('k-web').checked, android: $('k-android').checked, iphone: $('k-iphone').checked });
      toast('Phone run started');
    });
  $('robo').onclick = () => ask('Run Test Lab Robo?', 'Uses 1 of your 10 free virtual runs today.', 'Run', () => act({ do: 'robo' }));
  $('seed').onclick = () => ask('Make 200 test accounts?', 'They are marked as test, never count in real stats, and can be deleted any time.', 'Make', () => act({ do: 'seed', count: 200, appAccounts: 40 }));
  $('cleanup').onclick = () =>
    ask('Delete all test accounts?', 'Deletes every test account starting with tp, with their messages and avatars. Real accounts are never touched.', 'Delete', async () => {
      const r = await act({ do: 'cleanup' });
      toast(`Deleted ${r.deleted} test accounts`);
    });
  $('coupon').onclick = async () => {
    try {
      const r = await act({ do: 'coupon', days: 7 });
      $('couponOut').textContent = `${r.code} (${r.days} days, test accounts only)`;
    } catch (e) {
      $('couponOut').textContent = e.message;
    }
  };

  // ---- top buttons ----
  $('kill').onclick = () => {
    const on = !(S?.status?.killed === true);
    ask(on ? 'Stop all test traffic?' : 'Turn test traffic back on?', on ? 'The test server refuses the test key at once and all test users are dropped. Real users are not touched.' : 'The test key works again. Nothing runs until you press Run.', on ? 'Stop now' : 'Turn on', () =>
      act({ do: 'kill', on }),
    );
  };
  $('smoke').onclick = () => ask('Start a smoke test?', '10 test users for about 1.5 minutes on the test server.', 'Start', () => act({ do: 'smoke' }));
  $('heavy').onclick = () => {
    if (S?.queued?.at) return ask('Cancel the queued heavy run?', `Queued ${ist(S.queued.at)}.`, 'Cancel it', () => act({ do: 'unqueue' }));
    ask(
      'Start a heavy run?',
      `100 → 1k → 5k → 10k → 15k test users. It stops by itself at any limit. Outside quiet time (${S?.quiet.from}–${S?.quiet.to} IST) it waits and starts tonight.`,
      'Start',
      async () => {
        const r = await act({ do: 'heavy', shards: 8 });
        toast(r.queued ? `Queued for ${r.startsAt} IST` : 'Heavy run started');
      },
    );
  };
  document.querySelectorAll('[data-srv]').forEach(
    (b) =>
      (b.onclick = () =>
        ask(`${b.textContent} the test server?`, 'Only the gtex-test server. The live server cannot be touched from here.', b.textContent, () => act({ do: 'server', action: b.dataset.srv }))),
  );

  // ---- history report ----
  $('hist').onclick = async (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    $('rep').textContent = 'Loading…';
    try {
      const r = await api(`/api/report?id=${tr.dataset.id}&kind=${tr.dataset.kind}`);
      showVideos(tr.dataset.kind === 'devices' ? tr.dataset.id : null);
      $('rep').textContent =
        tr.dataset.kind === 'devices'
          ? [`${r.result.toUpperCase()}: ${r.passed}/${r.passed + r.failed} phones passed`, ...r.features.map((f) => `${f.fail ? 'FAIL' : 'ok  '}  ${f.feature}${f.devices.length ? '  (' + f.devices.join(', ') + ')' : ''}`), ...r.checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'}  ${c.check}: ${c.value ?? 'n/a'}`)].join('\n')
          : [
              `${r.result.toUpperCase()} · ${r.profile} · app ${r.appVersion} · up to ${fmt(r.maxUsers)} users`,
              r.stopReason ? `Stopped: ${r.stopReason}` : 'Not stopped',
              r.breakPoint ? `Break point about ${fmt(r.breakPoint)} users, breaks first: ${r.breaksFirst}` : '',
              `Message time p50/p95/p99: ${r.latencyMs.p50}/${r.latencyMs.p95}/${r.latencyMs.p99} ms`,
              `Errors ${r.errorRate}% · connection errors ${r.connectErrorRate}%`,
              `Server peak CPU ${r.server.cpuPeak}% · RAM ${r.server.memPeak}% · connections ${fmt(r.server.connectionsPeak)}`,
            ]
              .filter(Boolean)
              .join('\n');
    } catch (err) {
      $('rep').textContent = err.message;
    }
  };

  // ---- replays: screen recordings of a phone run ----
  async function showVideos(id) {
    const box = $('vids');
    box.innerHTML = '';
    if (!id) return;
    box.innerHTML = '<p class="mut sm">Loading recordings…</p>';
    try {
      const { videos } = await api(`/api/videos?id=${encodeURIComponent(id)}`);
      box.innerHTML = videos.length
        ? videos.map((v) => `<figure class="vid"><video controls preload="metadata" src="${esc(v.url)}" type="${esc(v.type)}"></video><figcaption class="sm"><b>${esc(v.device)}</b> · ${esc(v.test)}</figcaption></figure>`).join('')
        : '<p class="mut sm">No recordings for this run.</p>';
    } catch (err) {
      box.innerHTML = `<p class="mut sm">${esc(err.message)}</p>`;
    }
  }

  // ---- features ----
  async function loadFeatures() {
    const runs = Array.isArray(S?.runs) ? S.runs : [];
    const d = runs.find((r) => r.kind === 'devices');
    if (!d) {
      $('ftTitle').textContent = 'No phone run yet';
      $('ft').innerHTML = '';
      return;
    }
    try {
      const r = await api(`/api/report?id=${d.runId}&kind=devices`);
      const pass = r.features.filter((f) => !f.fail).length;
      $('ftTitle').textContent = `${pass} of ${r.features.length} features pass`;
      $('ftNote').textContent = `Phone run ${ist(r.at)} · ${r.passed}/${r.passed + r.failed} phones passed`;
      $('ft').innerHTML = r.features.map((f) => `<tr><td>${esc(f.feature)}</td><td>${Number(f.pass) || 0}</td><td>${Number(f.fail) || 0}</td><td>${esc(f.devices.join(', '))}</td></tr>`).join('');
      $('checks').textContent = r.checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'}  ${c.check}: ${c.value ?? 'n/a'}`).join('\n');
    } catch (e) {
      $('ftNote').textContent = e.message;
    }
  }

  // ---- settings ----
  async function loadLimits() {
    try {
      const j = await api('/api/limits');
      $('s-err').value = j.autoStop.errorRate * 100;
      $('s-p95').value = j.autoStop.p95Ms / 1000;
      $('s-cpu').value = j.autoStop.cpuPercent;
      $('s-ram').value = j.autoStop.memPercent;
      $('s-qs').value = j.quietTime.from;
      $('s-qe').value = j.quietTime.to;
      $('s-pass').value = j.pass.p95Ms / 1000;
    } catch (e) {
      toast(e.message);
    }
  }
  $('set').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/limits', {
        method: 'PUT',
        body: JSON.stringify({
          autoStop: { errorRate: +$('s-err').value / 100, p95Ms: +$('s-p95').value * 1000, cpuPercent: +$('s-cpu').value, memPercent: +$('s-ram').value },
          pass: { p95Ms: +$('s-pass').value * 1000 },
          quietTime: { from: $('s-qs').value, to: $('s-qe').value },
        }),
      });
      toast('Limits saved');
    } catch (err) {
      toast(err.message);
    }
  };

  // ---- loop ----
  async function refresh() {
    try {
      S = await api('/api/state');
      render();
    } catch (e) {
      if (e.message !== 'locked') toast(e.message);
    }
  }
  function start() {
    $('gate').hidden = true;
    $('app').hidden = false;
    route();
    phones();
    refresh();
  }
  setInterval(() => {
    if (!$('app').hidden && !document.hidden) refresh();
  }, 5000);
  KEY ? start() : lock('');
})();
