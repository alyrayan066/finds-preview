(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const tip = () => document.getElementById('tooltip');
  const niceMax = v => {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  };
  const el = (name, attrs = {}, parent) => {
    const e = document.createElementNS(NS, name);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    if (parent) parent.appendChild(e);
    return e;
  };

  function frame(host, opts, draw) {
    const render = () => {
      host.innerHTML = '';
      const width = Math.max(280, host.clientWidth || 600), height = opts.height || 240;
      const pad = {l: opts.padLeft || 64, r: 14, t: 12, b: 28};
      const svg = el('svg', {viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': opts.label || 'Chart'});
      host.appendChild(svg);
      const w = width - pad.l - pad.r, h = height - pad.t - pad.b;
      const all = opts.series.flatMap(s => s.values);
      const max = niceMax(Math.max(0, ...all)), min = Math.min(0, ...all);
      const y = v => pad.t + h - (v - min) / (max - min || 1) * h;
      const g = el('g', {class: 'grid'}, svg), ax = el('g', {class: 'axis'}, svg);
      for (let i = 0; i <= 4; i++) {
        const v = min + (max - min) * i / 4, yy = y(v);
        el('line', {x1: pad.l, x2: width - pad.r, y1: yy, y2: yy}, g);
        const t = el('text', {x: pad.l - 8, y: yy + 4, 'text-anchor': 'end'}, ax);
        t.textContent = opts.axis ? opts.axis(v) : v;
      }
      const n = opts.labels.length;
      const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 86))));
      const xOf = draw.x(pad, w, n);
      opts.labels.forEach((l, i) => {
        if (i === n - 1 ? false : i % step || n - 1 - i < step * 0.6) return;
        const t = el('text', {x: xOf(i), y: height - 8, 'text-anchor': i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}, ax);
        t.textContent = l;
      });
      draw.marks(svg, {pad, w, h, y, xOf, n});
      const guide = el('line', {class: 'guide', y1: pad.t, y2: pad.t + h, visibility: 'hidden'}, svg);
      const show = (i, cx, cy) => {
        if (i < 0 || i >= n) return;
        host.dataset.index = i;
        guide.setAttribute('x1', xOf(i)); guide.setAttribute('x2', xOf(i)); guide.setAttribute('visibility', 'visible');
        const t = tip();
        t.innerHTML = `<b>${esc(opts.tipLabels ? opts.tipLabels[i] : opts.labels[i])}</b>` + opts.series.map(s => `<div><i style="background:${s.color}"></i>${esc(s.name)}: ${esc(opts.format(s.values[i]))}</div>`).join('') + (opts.extra ? opts.extra(i) : '');
        t.hidden = false;
        const r = host.getBoundingClientRect();
        const px = cx ?? r.left + xOf(i) / width * r.width, py = cy ?? r.top + 20;
        t.style.left = Math.min(window.innerWidth - t.offsetWidth - 12, px + 14) + 'px';
        t.style.top = Math.max(8, py - t.offsetHeight - 10) + 'px';
      };
      const hide = () => { guide.setAttribute('visibility', 'hidden'); tip().hidden = true; };
      svg.addEventListener('mousemove', e => {
        const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * width;
        let best = 0, d = Infinity;
        for (let i = 0; i < n; i++) { const dd = Math.abs(xOf(i) - x); if (dd < d) { d = dd; best = i; } }
        show(best, e.clientX, e.clientY);
      });
      svg.addEventListener('mouseleave', hide);
      host.tabIndex = 0;
      host.onkeydown = e => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        let i = Number(host.dataset.index ?? -1);
        i = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : Math.min(n - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1)));
        show(i);
      };
      host.onblur = hide;
    };
    render();
    if (host._ro) host._ro.disconnect();
    let last = host.clientWidth;
    host._ro = new ResizeObserver(() => { if (Math.abs(host.clientWidth - last) > 4) { last = host.clientWidth; render(); } });
    host._ro.observe(host);
  }

  function line(host, opts) {
    if (!opts.labels.length) { host.innerHTML = '<p class="empty">No data in this period.</p>'; return; }
    frame(host, opts, {
      x: (pad, w, n) => i => pad.l + (n === 1 ? w / 2 : i / (n - 1) * w),
      marks: (svg, {y, xOf, n, pad, h}) => opts.series.forEach((s, si) => {
        const pts = s.values.map((v, i) => [xOf(i), y(v)]);
        if (s.fill !== false && si === 0 && n > 1) {
          const grad = el('linearGradient', {id: 'g' + Math.random().toString(36).slice(2), x1: 0, x2: 0, y1: 0, y2: 1}, svg);
          el('stop', {offset: '0%', 'stop-color': s.color, 'stop-opacity': .22}, grad);
          el('stop', {offset: '100%', 'stop-color': s.color, 'stop-opacity': 0}, grad);
          el('path', {d: `M${pts[0][0]},${pad.t + h} ` + pts.map(p => `L${p[0]},${p[1]}`).join(' ') + ` L${pts[n - 1][0]},${pad.t + h} Z`, fill: `url(#${grad.id})`}, svg);
        }
        el('path', {d: pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': s.dashed ? 1.6 : 2.2, 'stroke-dasharray': s.dashed ? '5 4' : '', 'stroke-linejoin': 'round', 'stroke-linecap': 'round'}, svg);
        if (n <= 40) pts.forEach(p => el('circle', {cx: p[0], cy: p[1], r: s.dashed ? 2 : 2.6, fill: s.dashed ? '#fff' : s.color, stroke: s.color, 'stroke-width': 1.2}, svg));
      })
    });
  }

  function bars(host, opts) {
    if (!opts.labels.length) { host.innerHTML = '<p class="empty">No data in this period.</p>'; return; }
    frame(host, opts, {
      x: (pad, w, n) => i => pad.l + (i + 0.5) * w / n,
      marks: (svg, {y, xOf, n, pad, h, w}) => {
        const k = opts.series.length, band = w / n, bw = Math.max(2, Math.min(34, band * 0.72 / k));
        opts.series.forEach((s, si) => s.values.forEach((v, i) => {
          const x = xOf(i) - (k * bw) / 2 + si * bw, top = y(Math.max(0, v)), base = y(0);
          el('rect', {x, y: Math.min(top, base), width: bw - (k > 1 ? 1.5 : 0), height: Math.max(v ? 1 : 0, Math.abs(base - top)), rx: Math.min(3, bw / 3), fill: s.color, opacity: s.dashed ? .45 : 1}, svg);
        }));
      }
    });
  }

  function hbars(host, rows, {format, onClick} = {}) {
    if (!rows.length) { host.innerHTML = '<p class="empty">Nothing to rank yet.</p>'; return; }
    const max = Math.max(...rows.map(r => r.value)) || 1;
    host.innerHTML = `<div class="hbars">${rows.map((r, i) => `<button type="button" class="hbar" data-i="${i}" title="${esc(r.label)}: ${esc(format(r.value))}"><span class="name">${esc(r.label)}</span><span class="track"><i style="width:${Math.max(2, r.value / max * 100)}%"></i></span><span class="val">${esc(format(r.value))}</span></button>`).join('')}</div>`;
    if (onClick) host.querySelectorAll('.hbar').forEach(b => b.onclick = () => onClick(rows[+b.dataset.i]));
  }

  const legend = series => `<div class="legend">${series.map(s => `<span><i style="background:${s.color};${s.dashed ? 'opacity:.55' : ''}"></i>${esc(s.name)}</span>`).join('')}</div>`;

  window.FindsCharts = {line, bars, hbars, legend};
})();
