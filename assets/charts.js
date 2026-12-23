/* 项目财务分析系统 · SVG 图表（无第三方依赖）
   FinCharts.cashflow(el, data)：年度净现金流量柱状图 + 累计净现金流量折线
   FinCharts.sensitivity(el, data)：单因素敏感性折线图 */
(function (root) {
  'use strict';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function nfmt(v, d) {
    d = d == null ? 0 : d;
    return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function niceTicks(min, max, count) {
    var span = max - min;
    if (!(span > 0)) return [min];
    var step0 = span / count;
    var mag = Math.pow(10, Math.floor(Math.log(step0) / Math.LN10));
    var norm = step0 / mag;
    var step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    var start = Math.ceil(min / step - 1e-9) * step;
    var out = [];
    for (var i = 0; i < 200; i++) {
      var v = start + i * step;
      if (v > max + step * 1e-6) break;
      out.push(Math.round(v / step) * step);
    }
    return out;
  }

  function cashflow(el, data) {
    var W = 720, H = 280, L = 72, R = 18, TP = 36, B = 42;
    var labels = data.labels, net = data.net, cum = data.cum;
    var n = net.length;
    var all = net.concat(cum, [0]);
    var vMax = Math.max.apply(null, all);
    var vMin = Math.min.apply(null, all);
    if (vMax === vMin) vMax = vMin + 1;
    var pad = (vMax - vMin) * 0.10;
    vMax += pad; vMin -= pad;
    var plotW = W - L - R, plotH = H - TP - B;
    function y(v) { return TP + (vMax - v) / (vMax - vMin) * plotH; }
    function x(i) { return L + plotW * (i + 0.5) / n; }

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="年度净现金流量柱状图与累计净现金流量折线图">';
    // 网格与 Y 轴刻度
    var ticks = niceTicks(vMin, vMax, 5);
    ticks.forEach(function (t) {
      var yy = y(t);
      svg += '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" class="' + (Math.abs(t) < 1e-9 ? 'axis-zero' : 'axis-grid') + '"/>';
      svg += '<text x="' + (L - 8) + '" y="' + (yy + 4) + '" text-anchor="end" class="axis-label">' + esc(nfmt(t)) + '</text>';
    });
    svg += '<text x="' + L + '" y="16" class="axis-unit">单位：' + esc(data.unit || '万元') + '</text>';
    // 图例
    svg += '<g class="legend">' +
      '<rect x="' + (W - R - 248) + '" y="6" width="11" height="11" class="bar-pos"/><text x="' + (W - R - 233) + '" y="16">净现金流量</text>' +
      '<line x1="' + (W - R - 156) + '" y1="11" x2="' + (W - R - 136) + '" y2="11" class="cum-line"/><text x="' + (W - R - 130) + '" y="16">累计净现金流量</text></g>';
    // 柱
    var bw = Math.max(10, Math.min(48, plotW / n * 0.52));
    var y0 = y(0);
    for (var i = 0; i < n; i++) {
      var yv = y(net[i]);
      var top = Math.min(y0, yv);
      var h = Math.max(1.5, Math.abs(yv - y0));
      var tip = labels[i] + '：净现金流量 ' + nfmt(net[i], 2) + ' 万元；累计净现金流量 ' + nfmt(cum[i], 2) + ' 万元';
      svg += '<rect x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) +
        '" rx="1.5" class="' + (net[i] >= 0 ? 'bar-pos' : 'bar-neg') + '" tabindex="0" role="img" aria-label="' + esc(tip) + '"><title>' + esc(tip) + '</title></rect>';
    }
    // 累计折线
    var pts = [];
    for (var j = 0; j < n; j++) pts.push(x(j).toFixed(1) + ',' + y(cum[j]).toFixed(1));
    svg += '<polyline points="' + pts.join(' ') + '" class="cum-line" fill="none"/>';
    for (var c = 0; c < n; c++) {
      var tipc = labels[c] + '：累计净现金流量 ' + nfmt(cum[c], 2) + ' 万元';
      svg += '<circle cx="' + x(c).toFixed(1) + '" cy="' + y(cum[c]).toFixed(1) + '" r="3.2" class="cum-dot" tabindex="0"><title>' + esc(tipc) + '</title></circle>';
    }
    // X 轴标签
    for (var k = 0; k < n; k++) {
      svg += '<text x="' + x(k).toFixed(1) + '" y="' + (H - 14) + '" text-anchor="middle" class="axis-label">' + esc(labels[k]) + '</text>';
    }
    svg += '</svg>';
    el.innerHTML = svg;
  }

  function sensitivity(el, data) {
    var W = 720, H = 300, L = 72, R = 22, TP = 44, B = 46;
    var factors = data.factors || [];
    var all = [0];
    factors.forEach(function (f) {
      f.points.forEach(function (p) { if (p.npv != null && isFinite(p.npv)) all.push(p.npv); });
    });
    if (data.selected && data.selected.npv != null && isFinite(data.selected.npv)) all.push(data.selected.npv);
    var vMax = Math.max.apply(null, all), vMin = Math.min.apply(null, all);
    if (vMax === vMin) vMax = vMin + 1;
    var pad = (vMax - vMin) * 0.10;
    vMax += pad; vMin -= pad;
    var dMin = -0.2, dMax = 0.2;
    var plotW = W - L - R, plotH = H - TP - B;
    function x(d) { return L + (d - dMin) / (dMax - dMin) * plotW; }
    function y(v) { return TP + (vMax - v) / (vMax - vMin) * plotH; }
    function pct(d) { var v = Math.round(d * 100); return (v > 0 ? '+' : '') + v + '%'; }

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="单因素敏感性分析折线图（NPV 对因素变动幅度）">';
    var ticks = niceTicks(vMin, vMax, 5);
    ticks.forEach(function (t) {
      var yy = y(t);
      svg += '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" class="' + (Math.abs(t) < 1e-9 ? 'axis-zero' : 'axis-grid') + '"/>';
      svg += '<text x="' + (L - 8) + '" y="' + (yy + 4) + '" text-anchor="end" class="axis-label">' + esc(nfmt(t)) + '</text>';
    });
    [-0.2, -0.1, 0, 0.1, 0.2].forEach(function (d) {
      var xx = x(d);
      svg += '<line x1="' + xx + '" y1="' + TP + '" x2="' + xx + '" y2="' + (H - B) + '" class="' + (d === 0 ? 'axis-zero' : 'axis-grid') + '"/>';
      svg += '<text x="' + xx + '" y="' + (H - 22) + '" text-anchor="middle" class="axis-label">' + esc((d > 0 ? '+' : '') + Math.round(d * 100) + '%') + '</text>';
    });
    svg += '<text x="' + L + '" y="16" class="axis-unit">NPV（万元）</text>';
    svg += '<text x="' + (L + plotW / 2) + '" y="' + (H - 4) + '" text-anchor="middle" class="axis-label">因素变动幅度</text>';

    // 图例
    var lx = L + 120;
    factors.forEach(function (f) {
      svg += '<g class="legend"><line x1="' + lx + '" y1="11" x2="' + (lx + 16) + '" y2="11" style="stroke:' + f.color + ';stroke-width:2.5"/><text x="' + (lx + 20) + '" y="16">' + esc(f.name) + '</text></g>';
      lx += 92;
    });
    svg += '<g class="legend"><path d="M' + (lx + 4) + ',6 L' + (lx + 10) + ',11 L' + (lx + 4) + ',16 L' + (lx - 2) + ',11 Z" class="crit-dot"/><text x="' + (lx + 14) + '" y="16">临界点（NPV=0）</text></g>';

    // 曲线
    factors.forEach(function (f) {
      var pts = [];
      f.points.forEach(function (p) {
        if (p.npv == null || !isFinite(p.npv)) return;
        pts.push(x(p.d).toFixed(1) + ',' + y(p.npv).toFixed(1));
      });
      if (pts.length >= 2) svg += '<polyline points="' + pts.join(' ') + '" fill="none" style="stroke:' + f.color + ';stroke-width:2.5"/>';
      f.points.forEach(function (p) {
        if (p.npv == null || !isFinite(p.npv)) return;
        var tip = f.name + ' ' + pct(p.d) + '：NPV ' + nfmt(p.npv, 2) + ' 万元' + (p.irr != null ? '，IRR ' + (p.irr * 100).toFixed(2) + '%' : '');
        svg += '<circle cx="' + x(p.d).toFixed(1) + '" cy="' + y(p.npv).toFixed(1) + '" r="3.4" tabindex="0" style="fill:' + f.color + '" class="sens-dot"><title>' + esc(tip) + '</title></circle>';
      });
    });

    // 临界点标记（仅显示在 ±20% 内）
    (data.criticals || []).forEach(function (cr) {
      if (cr.d == null || cr.d < dMin || cr.d > dMax) return;
      var cx = x(cr.d), cy = y(0);
      svg += '<path d="M' + cx + ',' + (cy - 6) + ' L' + (cx + 6) + ',' + cy + ' L' + cx + ',' + (cy + 6) + ' L' + (cx - 6) + ',' + cy + ' Z" class="crit-dot" tabindex="0"><title>' + esc(cr.name + ' 临界点 ' + pct(cr.d) + '（NPV=0）') + '</title></path>';
    });

    // 滑杆当前点
    if (data.selected && data.selected.npv != null && isFinite(data.selected.npv)) {
      var sf = factors.filter(function (f) { return f.key === data.selected.key; })[0];
      var col = sf ? sf.color : '#111';
      var tip = '当前：' + (sf ? sf.name : '') + ' ' + pct(data.selected.d) + ' → NPV ' + nfmt(data.selected.npv, 2) + ' 万元';
      svg += '<circle cx="' + x(data.selected.d).toFixed(1) + '" cy="' + y(data.selected.npv).toFixed(1) + '" r="6.5" class="sens-sel" style="stroke:' + col + '" tabindex="0"><title>' + esc(tip) + '</title></circle>';
    }
    svg += '</svg>';
    el.innerHTML = svg;
  }

  root.FinCharts = { cashflow: cashflow, sensitivity: sensitivity };
})(typeof globalThis !== 'undefined' ? globalThis : this);
