/* 项目财务分析系统 · 应用层：参数输入、摘要、图表、报表、导出、本地保存 */
(function () {
  'use strict';
  var M = window.FinModel, Preset = window.FinPreset, Charts = window.FinCharts, Xlsx = window.FinXlsx;
  var KEY = 'fin-analysis-inputs-v1';

  var state = {
    inputs: null, out: null, sens: null,
    tab: 'sum', sensFactor: 'revenue', sensD: 0
  };
  var paramsEl = null;
  var debTimer = null;

  /* ---------------- 基础工具 ---------------- */
  function $(id) { return document.getElementById(id); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function round(v, d) { var p = Math.pow(10, d == null ? 4 : d); return Math.round(v * p) / p; }
  function escHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmtNum(v, d) {
    if (v == null || !isFinite(v)) return '—';
    d = d == null ? 2 : d;
    return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function setPath(obj, path, val) {
    var parts = path.split('.'), cur = obj;
    for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
    cur[parts[parts.length - 1]] = val;
  }
  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  /* ---------------- 本地存储 ---------------- */
  function saveInputs() {
    try { localStorage.setItem(KEY, JSON.stringify(state.inputs)); setSaveState('已自动保存'); } catch (e) { /* 忽略 */ }
  }
  function loadInputs() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (obj && obj.base && obj.investment && obj.funding && obj.loan && obj.wcDays && obj.dep && obj.cost && obj.distribution) return obj;
    } catch (e) { /* 忽略 */ }
    return null;
  }
  function setSaveState(text) { var el = $('save-state'); if (el) el.textContent = text; }

  /* ---------------- 参数面板 ---------------- */
  function inputHtml(path, kind, value, opts) {
    opts = opts || {};
    var v = value;
    if (kind === 'pct') v = (value == null || !isFinite(value)) ? '' : round(value * 100, 4);
    var attrs = '';
    if (opts.min !== undefined) attrs += ' min="' + opts.min + '"';
    if (opts.max !== undefined) attrs += ' max="' + opts.max + '"';
    attrs += ' step="' + (opts.step !== undefined ? opts.step : 'any') + '"';
    return '<input type="number" inputmode="decimal" data-path="' + path + '" data-kind="' + kind + '" value="' + v + '"' + attrs + ' autocomplete="off">';
  }
  function fieldHtml(label, path, kind, value, opts) {
    opts = opts || {};
    return '<label class="field"><span class="fname">' + label + '</span>' +
      '<span class="fctl">' + inputHtml(path, kind, value, opts) + (opts.unit ? '<em class="unit">' + opts.unit + '</em>' : '') + '</span>' +
      '<span class="ferr" data-err="' + path + '"></span></label>';
  }
  function textField(label, path, value, placeholder) {
    return '<label class="field full"><span class="fname">' + label + '</span><span class="fctl">' +
      '<input type="text" data-path="' + path + '" data-kind="text" value="' + escHtml(value || '') + '" placeholder="' + escHtml(placeholder || '') + '" autocomplete="off">' +
      '</span><span class="ferr" data-err="' + path + '"></span></label>';
  }
  function selectField(label, path, value, options) {
    var sel = '<select data-path="' + path + '" data-kind="select">' + options.map(function (o) {
      return '<option value="' + o.v + '"' + (o.v === value ? ' selected' : '') + '>' + escHtml(o.t) + '</option>';
    }).join('') + '</select>';
    return '<label class="field"><span class="fname">' + label + '</span><span class="fctl">' + sel + '</span><span class="ferr" data-err="' + path + '"></span></label>';
  }
  function sectionHtml(id, title, open, body) {
    return '<details class="psec" data-sec="' + id + '"' + (open ? ' open' : '') + '><summary>' + title + '</summary><div class="psec-body">' + body + '</div></details>';
  }
  function miniCell(input, path) {
    return '<td>' + input + '<span class="ferr cell-err" data-err="' + path + '"></span></td>';
  }

  var DEP_METHODS = [
    { v: 'straight', t: '平均年限法' },
    { v: 'doubleDeclining', t: '双倍余额递减法' },
    { v: 'sumDigits', t: '年数总和法' }
  ];
  var DEP_NAMES = ['房屋及建筑物', '设备及安装', '土地征用费'];
  var ITEM_FALLBACK = ['主要项目', '辅助项目', '公共工程', '环境工程'];

  function buildParams() {
    var inp = state.inputs, b = inp.base, inv = inp.investment, fd = inp.funding, ln = inp.loan;
    var dp = inp.dep, cs = inp.cost, ds = inp.distribution, wd = inp.wcDays;
    var html = '';

    /* 基础数据 */
    html += sectionHtml('base', '① 基础数据', true,
      textField('项目名称', 'meta.name', inp.meta.name, '示例项目') +
      textField('所处行业', 'meta.industry', inp.meta.industry, '') +
      textField('建设地点', 'meta.location', inp.meta.location, '') +
      '<div class="grid2">' +
      fieldHtml('建设期', 'base.buildYears', 'int', b.buildYears, { min: 1, max: 10, step: 1, unit: '年' }) +
      fieldHtml('运营期', 'base.operateYears', 'int', b.operateYears, { min: 1, max: 30, step: 1, unit: '年' }) +
      '</div>' +
      '<div class="subhead">生产负荷（按运营年逐年，%）</div><div class="grid3" id="dyn-loads"></div><span class="ferr" data-err="base.loads"></span>' +
      '<div class="grid2">' +
      fieldHtml('基准收益率', 'base.benchmarkRate', 'pct', b.benchmarkRate, { min: 0, max: 100, step: 0.1, unit: '%' }) +
      fieldHtml('基准静态回收期', 'base.benchmarkPt', 'num', b.benchmarkPt, { min: 0, step: 0.1, unit: '年' }) +
      fieldHtml('基准动态回收期', 'base.benchmarkPD', 'num', b.benchmarkPD, { min: 0, step: 0.1, unit: '年' }) +
      fieldHtml('所得税率', 'base.incomeTaxRate', 'pct', b.incomeTaxRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      fieldHtml('增值税率', 'base.vatRate', 'pct', b.vatRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      fieldHtml('城市维护建设税率', 'base.urbanTaxRate', 'pct', b.urbanTaxRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      fieldHtml('教育费附加税率', 'base.eduTaxRate', 'pct', b.eduTaxRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      fieldHtml('年设计产量', 'base.annualOutput', 'num', b.annualOutput, { min: 0, unit: '吨' }) +
      fieldHtml('产品单价', 'base.unitPrice', 'num', b.unitPrice, { min: 0, unit: '万元/吨' }) +
      '</div>'
    );

    /* 建设投资 */
    var itemRows = '';
    inv.items.forEach(function (it, idx) {
      var qp = 'investment.items.' + idx + '.quantity', up = 'investment.items.' + idx + '.unitPrice', ep = 'investment.items.' + idx + '.equipment';
      itemRows += '<tr><td class="c-name">' + escHtml(it.name || ITEM_FALLBACK[idx]) + '</td>' +
        miniCell(inputHtml(qp, 'num', it.quantity, { min: 0 }), qp) +
        miniCell(inputHtml(up, 'num', it.unitPrice, { min: 0 }), up) +
        miniCell(inputHtml(ep, 'num', it.equipment, { min: 0 }), ep) + '</tr>';
    });
    html += sectionHtml('invest', '② 建设投资估算', true,
      '<div class="subhead">工程费用基础数据（建筑工程费 = 工程量 × 单价；安装工程费 = 设备购置费 × 安装费率）</div>' +
      '<table class="mini"><thead><tr><th>项目</th><th>工程量</th><th>单价（万元）</th><th>设备购置费（万元）</th></tr></thead><tbody>' + itemRows + '</tbody></table>' +
      '<div class="grid2">' +
      fieldHtml('安装费率', 'investment.installRate', 'pct', inv.installRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      fieldHtml('基本预备费率', 'investment.basicReserveRate', 'pct', inv.basicReserveRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      fieldHtml('涨价预备费率', 'investment.priceReserveRate', 'pct', inv.priceReserveRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      '</div>' +
      '<div class="subhead">其他费用</div><div class="grid2">' +
      fieldHtml('土地征用费', 'investment.land', 'num', inv.land, { min: 0, unit: '万元' }) +
      fieldHtml('开办费', 'investment.startup', 'num', inv.startup, { min: 0, unit: '万元' }) +
      fieldHtml('专利技术使用费', 'investment.patent', 'num', inv.patent, { min: 0, unit: '万元' }) +
      '</div>'
    );

    /* 资金筹措 */
    html += sectionHtml('funding', '③ 资金筹措', true,
      '<div class="subhead">建设投资年度分配比例（按建设年，%）</div><div class="grid3" id="dyn-invshare"></div><span class="ferr" data-err="funding.investmentShare"></span>' +
      '<div class="subhead">建设期分年借款比例（按建设年，%）</div><div class="grid3" id="dyn-loanshare"></div><span class="ferr" data-err="funding.loanShare"></span>' +
      '<div class="grid2">' +
      fieldHtml('流动资金借款比例', 'funding.workingLoanRatio', 'pct', fd.workingLoanRatio, { min: 0, max: 100, step: 1, unit: '%' }) +
      '</div>'
    );

    /* 借款还本付息 */
    html += sectionHtml('loan', '④ 借款还本付息', true,
      '<div class="grid2">' +
      fieldHtml('固定资产借款利率', 'base.longLoanRate', 'pct', b.longLoanRate, { min: 0, max: 100, step: 0.1, unit: '%' }) +
      fieldHtml('流动资金借款利率', 'base.workingLoanRate', 'pct', b.workingLoanRate, { min: 0, max: 100, step: 0.1, unit: '%' }) +
      selectField('还款方式', 'loan.method', ln.method, [{ v: 'equalPrincipal', t: '等额本金' }, { v: 'equalPayment', t: '等额本息' }]) +
      fieldHtml('还款起始（运营年第几年）', 'loan.repayStartOpYear', 'int', ln.repayStartOpYear, { min: 1, max: 30, step: 1, unit: '年' }) +
      fieldHtml('还款年限', 'loan.repayYears', 'int', ln.repayYears, { min: 1, max: 30, step: 1, unit: '年' }) +
      '</div><p class="hint">建设期利息按“当年借款全年计息”口径：各年应计利息 =（以前年度累计借款本息 + 当年借款）× 固定资产借款利率。</p>'
    );

    /* 流动资金估算 */
    html += sectionHtml('wc', '⑤ 流动资金估算（最低周转天数）', false,
      '<div class="grid2">' +
      fieldHtml('应收账款', 'wcDays.receivable', 'num', wd.receivable, { min: 0, unit: '天' }) +
      fieldHtml('原材料', 'wcDays.raw', 'num', wd.raw, { min: 0, unit: '天' }) +
      fieldHtml('燃料动力', 'wcDays.fuel', 'num', wd.fuel, { min: 0, unit: '天' }) +
      fieldHtml('在产品', 'wcDays.wip', 'num', wd.wip, { min: 0, unit: '天' }) +
      fieldHtml('产成品', 'wcDays.finished', 'num', wd.finished, { min: 0, unit: '天' }) +
      fieldHtml('现金', 'wcDays.cash', 'num', wd.cash, { min: 0, unit: '天' }) +
      fieldHtml('应付账款', 'wcDays.payable', 'num', wd.payable, { min: 0, unit: '天' }) +
      '</div>'
    );

    /* 折旧与摊销 */
    var catRows = '';
    dp.cats.forEach(function (c, idx) {
      catRows += '<tr><td class="c-name">' + escHtml(DEP_NAMES[idx]) + ' <span class="cat-orig" data-cat-orig="' + idx + '"></span></td>' +
        miniCell(inputHtml('dep.cats.' + idx + '.life', 'int', c.life, { min: 1, max: 100, step: 1 }), 'dep.cats.' + idx + '.life') +
        miniCell(inputHtml('dep.cats.' + idx + '.residualRate', 'pct', c.residualRate, { min: 0, max: 99.9, step: 1 }), 'dep.cats.' + idx + '.residualRate') +
        '<td><select data-path="dep.cats.' + idx + '.method" data-kind="select">' + DEP_METHODS.map(function (m) {
          return '<option value="' + m.v + '"' + (m.v === c.method ? ' selected' : '') + '>' + m.t + '</option>';
        }).join('') + '</select></td></tr>';
    });
    html += sectionHtml('dep', '⑥ 折旧与摊销', false,
      '<div class="subhead">固定资产折旧（原值随建设投资自动形成）</div>' +
      '<table class="mini"><thead><tr><th>资产类别</th><th>折旧年限（年）</th><th>残值率（%）</th><th>折旧方法</th></tr></thead><tbody>' + catRows + '</tbody></table>' +
      '<div class="grid2">' +
      fieldHtml('无形资产摊销年限', 'dep.intangibleLife', 'int', dp.intangibleLife, { min: 1, max: 100, step: 1, unit: '年' }) +
      fieldHtml('其他资产（开办费）摊销年限', 'dep.otherLife', 'int', dp.otherLife, { min: 1, max: 100, step: 1, unit: '年' }) +
      '</div>'
    );

    /* 成本费用 */
    html += sectionHtml('cost', '⑦ 成本费用参数', false,
      '<div class="grid2">' +
      fieldHtml('单位产品原材料成本', 'cost.unitMaterial', 'num', cs.unitMaterial, { min: 0, unit: '万元' }) +
      fieldHtml('单位产品燃料动力成本', 'cost.unitFuel', 'num', cs.unitFuel, { min: 0, unit: '万元' }) +
      fieldHtml('员工人数', 'cost.headcount', 'num', cs.headcount, { min: 0, unit: '人' }) +
      fieldHtml('人均年工资福利', 'cost.wage', 'num', cs.wage, { min: 0, unit: '万元/人·年' }) +
      fieldHtml('修理费率', 'cost.repairRate', 'pct', cs.repairRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      fieldHtml('其他费用综合费率', 'cost.otherRate', 'pct', cs.otherRate, { min: 0, max: 100, step: 0.5, unit: '%' }) +
      '</div><p class="hint">工资及福利费、外购原材料、外购燃料动力随生产负荷变动；修理费 = 折旧费 × 修理费率；其他费用 =（外购原材料 + 燃料动力 + 工资及福利费）× 综合费率。</p>'
    );

    /* 利润分配 */
    html += sectionHtml('dist', '⑧ 利润分配与所得税', false,
      '<div class="grid2">' +
      fieldHtml('盈余公积金比例', 'distribution.reserveRate', 'pct', ds.reserveRate, { min: 0, max: 100, step: 1, unit: '%' }) +
      fieldHtml('盈余公益金比例', 'distribution.publicRate', 'pct', ds.publicRate, { min: 0, max: 100, step: 1, unit: '%' }) +
      '</div><p class="hint">所得税按税法口径：亏损年不缴税，亏损向后结转弥补（最长 5 年），所得税 = max(0, 应纳税所得额) × 所得税率。</p>'
    );

    paramsEl.innerHTML = html;
  }

  function renderDynamicLists() {
    var inp = state.inputs, b = inp.base, fd = inp.funding;
    var m = Math.round(b.buildYears), n = Math.round(b.operateYears);
    if (!(m >= 1 && m <= 10 && n >= 1 && n <= 30)) return;
    var h = '';
    for (var k = 0; k < n; k++) {
      var p = 'base.loads.' + k;
      h += '<label class="field mini"><span class="fname">第 ' + (m + k + 1) + ' 年（运营第 ' + (k + 1) + ' 年）</span><span class="fctl">' +
        inputHtml(p, 'pct', b.loads[k], { min: 0, max: 200, step: 1 }) + '<em class="unit">%</em></span><span class="ferr" data-err="' + p + '"></span></label>';
    }
    $('dyn-loads').innerHTML = h;
    h = '';
    for (var j = 0; j < m; j++) {
      var p1 = 'funding.investmentShare.' + j;
      h += '<label class="field mini"><span class="fname">第 ' + (j + 1) + ' 年</span><span class="fctl">' +
        inputHtml(p1, 'pct', fd.investmentShare[j], { min: 0, max: 100, step: 1 }) + '<em class="unit">%</em></span><span class="ferr" data-err="' + p1 + '"></span></label>';
    }
    $('dyn-invshare').innerHTML = h;
    h = '';
    for (var j2 = 0; j2 < m; j2++) {
      var p2 = 'funding.loanShare.' + j2;
      h += '<label class="field mini"><span class="fname">第 ' + (j2 + 1) + ' 年</span><span class="fctl">' +
        inputHtml(p2, 'pct', fd.loanShare[j2], { min: 0, max: 100, step: 1 }) + '<em class="unit">%</em></span><span class="ferr" data-err="' + p2 + '"></span></label>';
    }
    $('dyn-loanshare').innerHTML = h;
  }

  function resizePeriods() {
    var b = state.inputs.base, fd = state.inputs.funding, ln = state.inputs.loan;
    var m = Math.round(b.buildYears), n = Math.round(b.operateYears);
    if (!(m >= 1 && m <= 10 && n >= 1 && n <= 30)) return;
    // 生产负荷
    var loads = Array.isArray(b.loads) ? b.loads.slice() : [];
    while (loads.length < n) loads.push(1);
    if (loads.length > n) loads.length = n;
    b.loads = loads;
    // 建设投资年度分配比例
    var s = Array.isArray(fd.investmentShare) ? fd.investmentShare.slice() : [];
    if (s.length < m) {
      var used = 0;
      s.forEach(function (v) { if (isFinite(v)) used += v; });
      var rest = 1 - used;
      var add = m - s.length;
      for (var i = 0; i < add; i++) s.push(rest > 1e-9 ? rest / add : 0);
    } else if (s.length > m) s.length = m;
    fd.investmentShare = s;
    // 借款比例
    var ls = Array.isArray(fd.loanShare) ? fd.loanShare.slice() : [];
    if (ls.length < m) { var fill = ls.length ? ls[ls.length - 1] : 0.4; while (ls.length < m) ls.push(fill); }
    else if (ls.length > m) ls.length = m;
    fd.loanShare = ls;
    // 还款参数收敛到合法范围
    if (!isFinite(ln.repayStartOpYear) || ln.repayStartOpYear < 1) ln.repayStartOpYear = 1;
    if (ln.repayStartOpYear > n) ln.repayStartOpYear = n;
    var maxR = n - Math.round(ln.repayStartOpYear) + 1;
    if (!isFinite(ln.repayYears) || ln.repayYears < 1) ln.repayYears = 1;
    if (ln.repayYears > maxR) ln.repayYears = maxR;
  }
  function syncLoanInputs() {
    var ln = state.inputs.loan;
    ['loan.repayStartOpYear', 'loan.repayYears'].forEach(function (p) {
      var el = paramsEl.querySelector('[data-path="' + p + '"]');
      if (el) el.value = getPath(state.inputs, p);
    });
  }

  /* ---------------- 事件 ---------------- */
  function onParamInput(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var path = el.getAttribute('data-path');
    if (!path) return;
    var kind = el.getAttribute('data-kind');
    var val;
    if (kind === 'select' || kind === 'text') {
      val = el.value;
    } else {
      var s = String(el.value).trim();
      if (s === '') val = NaN;
      else {
        var num = Number(s);
        val = kind === 'pct' ? num / 100 : num;
      }
    }
    setPath(state.inputs, path, val);
    if (path === 'base.buildYears' || path === 'base.operateYears') {
      var b = state.inputs.base;
      if (isFinite(b.buildYears) && isFinite(b.operateYears)) {
        resizePeriods();
        renderDynamicLists();
        syncLoanInputs();
      }
    }
    saveInputs();
    scheduleRecompute();
  }
  function scheduleRecompute() {
    clearTimeout(debTimer);
    debTimer = setTimeout(recompute, 120);
  }

  function applyErrors(errors) {
    paramsEl.querySelectorAll('.invalid').forEach(function (el) { el.classList.remove('invalid'); });
    paramsEl.querySelectorAll('.ferr').forEach(function (el) { el.textContent = ''; });
    var banner = $('error-banner');
    if (!errors || !errors.length) { banner.hidden = true; banner.textContent = ''; return; }
    banner.hidden = false;
    banner.textContent = '输入有误（' + errors.length + ' 项）：请修正左侧标红的字段，修正后自动重算。';
    errors.forEach(function (e) {
      var el = paramsEl.querySelector('[data-path="' + e.path + '"]');
      if (el) el.classList.add('invalid');
      var fe = paramsEl.querySelector('[data-err="' + e.path + '"]');
      if (fe) fe.textContent = e.message;
    });
  }
  function setStale(on) {
    var main = $('main'), stale = $('stale');
    if (on) { main.classList.add('stale'); stale.hidden = false; }
    else { main.classList.remove('stale'); stale.hidden = true; }
  }

  function recompute() {
    var out = M.compute(state.inputs);
    state.out = out;
    if (out.errors && out.errors.length) {
      applyErrors(out.errors);
      setStale(true);
      return;
    }
    applyErrors([]);
    setStale(false);
    state.sens = M.analyzeSensitivity(state.inputs, out);
    renderResults();
  }

  /* ---------------- 评价摘要 ---------------- */
  function judgeNpv(v) { return (v != null && v >= -1e-9) ? ['ok', '达标'] : ['bad', '未达标']; }
  function judgeIrr(v, ic) {
    if (v == null) return ['na', '无法求解'];
    return v >= ic - 1e-12 ? ['ok', '达标'] : ['bad', '未达标'];
  }
  function judgePay(v, base) {
    if (v == null) return ['na', '计算期内未回收'];
    return v <= base + 1e-9 ? ['ok', '达标'] : ['bad', '未达标'];
  }
  function stTag(st, label) { return '<span class="st st-' + st + '">' + label + '</span>'; }

  function renderSummary(o, inp) {
    var ic = inp.base.benchmarkRate, bPt = inp.base.benchmarkPt, bPD = inp.base.benchmarkPD;
    var groups = [
      { name: '全部投资 · 所得税前', d: o.ind.allPre },
      { name: '全部投资 · 所得税后', d: o.ind.allPost },
      { name: '资本金 · 所得税前', d: o.ind.eqPre },
      { name: '资本金 · 所得税后', d: o.ind.eqPost }
    ];
    var html = '';
    var fails = [];
    groups.forEach(function (g) {
      var jn = judgeNpv(g.d.npv), ji = judgeIrr(g.d.irr, ic), jpt = judgePay(g.d.pt, bPt), jpd = judgePay(g.d.pd, bPD);
      g.items = [['净现值', jn], ['内部收益率', ji], ['静态回收期', jpt], ['动态回收期', jpd]];
      g.items.forEach(function (it) { if (it[1][0] !== 'ok') fails.push(g.name + '「' + it[0] + '」' + it[1][1]); });
      html += '<div class="kpi-group"><div class="kpi-head">' + escHtml(g.name) + '</div><div class="kpi-cells">' +
        '<div class="kpi"><div class="kpi-label">净现值 NPV（万元）</div><div class="kpi-valrow"><span class="kpi-val">' + fmtNum(g.d.npv, 2) + '</span>' + stTag(jn[0], jn[1]) + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">内部收益率 IRR</div><div class="kpi-valrow"><span class="kpi-val">' + (g.d.irr == null ? '—' : (g.d.irr * 100).toFixed(2) + '%') + '</span>' + stTag(ji[0], ji[1]) + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">静态投资回收期（年）</div><div class="kpi-valrow"><span class="kpi-val">' + (g.d.pt == null ? '—' : g.d.pt.toFixed(2)) + '</span>' + stTag(jpt[0], jpt[1]) + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">动态投资回收期（年）</div><div class="kpi-valrow"><span class="kpi-val">' + (g.d.pd == null ? '—' : g.d.pd.toFixed(2)) + '</span>' + stTag(jpd[0], jpd[1]) + '</div></div>' +
        '</div></div>';
    });
    $('kpi-grid').innerHTML = html;

    var verdict;
    if (!fails.length) {
      verdict = '综合结论：全部 16 项评价结论均达标（NPV ≥ 0、IRR ≥ 基准收益率 ' + (ic * 100).toFixed(1) + '%、静态回收期 ≤ ' + bPt + ' 年、动态回收期 ≤ ' + bPD + ' 年）。';
    } else {
      verdict = '综合结论：存在未达标 / 未求出的分项（共 ' + fails.length + ' 项），按项目评估惯例保留分项差异——' + fails.join('；') + '。';
    }
    $('verdict').innerHTML = '<div class="verdict-box ' + (fails.length ? 'has-fail' : 'all-ok') + '">' + escHtml(verdict) + '</div>';

    // 补充指标
    var extra = [
      ['总投资（万元）', fmtNum(o.ind.totalInvestment, 2)],
      ['项目资本金（万元）', fmtNum(o.ind.totalEquity, 2)],
      ['总投资收益率', o.ind.roi == null ? '—' : (o.ind.roi * 100).toFixed(2) + '%'],
      ['资本金净利润率', o.ind.roe == null ? '—' : (o.ind.roe * 100).toFixed(2) + '%'],
      ['盈亏平衡点（正常年）', o.ind.bepNormal == null ? '—' : (o.ind.bepNormal * 100).toFixed(2) + '%'],
      ['借款偿还期（年）', String(o.ind.repayPeriod)],
      ['利息备付率（正常年）', o.ind.icrNormal == null ? '—' : o.ind.icrNormal.toFixed(2)],
      ['偿债备付率（正常年）', o.ind.dscrNormal == null ? '—' : o.ind.dscrNormal.toFixed(2)],
      ['资产负债率（正常年）', o.ind.debtRatioNormal == null ? '—' : (o.ind.debtRatioNormal * 100).toFixed(2) + '%'],
      ['流动比率（正常年）', o.ind.currentRatioNormal == null ? '—' : o.ind.currentRatioNormal.toFixed(2)],
      ['速动比率（正常年）', o.ind.quickRatioNormal == null ? '—' : o.ind.quickRatioNormal.toFixed(2)]
    ];
    $('extra-kpis').innerHTML = extra.map(function (kv) {
      return '<div class="x-kpi"><span class="x-k">' + kv[0] + '</span><span class="x-v">' + kv[1] + '</span></div>';
    }).join('');
  }

  /* ---------------- 图表与敏感性 ---------------- */
  var SENS_COLORS = { investment: '#6a1b9a', revenue: '#2e7d32', cost: '#ef6c00' };

  function updateSensUI() {
    var sens = state.sens;
    if (!sens) return;
    var selKey = state.sensFactor, d = state.sensD / 100;
    var cur = null;
    if (d === 0) cur = { npv: sens.base.npv, irr: sens.base.irr };
    else {
      var o2 = M.compute(M.perturb(state.inputs, selKey, d));
      if (!o2.errors || !o2.errors.length) cur = { npv: o2.ind.allPost.npv, irr: o2.ind.allPost.irr };
    }
    var f = sens.factors.filter(function (x) { return x.key === selKey; })[0];
    $('sens-slider-val').textContent = (state.sensD > 0 ? '+' : '') + state.sensD + '%';
    var ro = $('sens-readout');
    if (cur && f) {
      var base = sens.base;
      var dNpv = cur.npv - base.npv;
      var rel = Math.abs(base.npv) > 1e-9 ? dNpv / Math.abs(base.npv) * 100 : null;
      ro.innerHTML = '<strong>' + escHtml(f.name) + ' ' + (state.sensD > 0 ? '+' : '') + state.sensD + '%</strong> 时：净现值 <strong>' + fmtNum(cur.npv, 2) + '</strong> 万元' +
        (Math.abs(dNpv) < 0.005 ? '（与基准一致）' : '（较基准 ' + (dNpv > 0 ? '+' : '') + fmtNum(dNpv, 2) + ' 万元，' + (rel == null ? '—' : (rel > 0 ? '+' : '') + rel.toFixed(1) + '%') + '）') +
        '；内部收益率 <strong>' + (cur.irr == null ? '无法求解' : (cur.irr * 100).toFixed(2) + '%') + '</strong>（基准 ' + (base.irr == null ? '—' : (base.irr * 100).toFixed(2) + '%') + '）';
    } else {
      ro.textContent = '当前输入无法完成该变动下的测算。';
    }
    Charts.sensitivity($('chart-sens'), {
      factors: sens.factors.map(function (x) { return { key: x.key, name: x.name, color: SENS_COLORS[x.key], points: x.points }; }),
      criticals: sens.factors.map(function (x) { return { name: x.name, d: x.critical, color: SENS_COLORS[x.key] }; }),
      selected: cur ? { key: selKey, d: d, npv: cur.npv } : null
    });
  }

  function renderSensPanel() {
    var sens = state.sens;
    if (!sens) return;
    var sel = $('sens-factor');
    sel.innerHTML = sens.factors.map(function (f) { return '<option value="' + f.key + '">' + escHtml(f.name) + '</option>'; }).join('');
    sel.value = state.sensFactor;
    $('sens-slider').value = state.sensD;
    var fs = sens.factors.slice().sort(function (a, b) { return (a.rank || 9) - (b.rank || 9); });
    var html = '<div class="tbl-wrap"><table class="rpt sens-table"><thead><tr><th>排序</th><th>因素</th><th>敏感度系数 β</th><th>NPV（−10%）</th><th>NPV（+10%）</th><th>临界点（NPV=0）</th></tr></thead><tbody>';
    fs.forEach(function (f) {
      var p10 = f.points.filter(function (p) { return p.d === 0.1; })[0];
      var pm10 = f.points.filter(function (p) { return p.d === -0.1; })[0];
      html += '<tr><td class="c-num">' + (f.rank || '—') + '</td><td class="c-name">' + escHtml(f.name) + '</td><td class="c-num">' + (f.beta == null ? '—' : f.beta.toFixed(2)) +
        '</td><td class="c-num">' + (pm10 && pm10.npv != null ? fmtNum(pm10.npv, 2) : '—') +
        '</td><td class="c-num">' + (p10 && p10.npv != null ? fmtNum(p10.npv, 2) : '—') +
        '</td><td class="c-num">' + (f.critical == null ? '无临界点' : (f.critical > 0 ? '+' : '') + (f.critical * 100).toFixed(1) + '%') + '</td></tr>';
    });
    html += '</tbody></table></div><p class="tbl-note">敏感度系数 β = NPV 变动率 ÷ 因素变动率（取 +10% 处），|β| 越大越敏感；临界点为使 NPV = 0 的因素变动幅度。指标口径：全部投资 · 所得税后。</p>';
    $('sens-table').innerHTML = html;
    updateSensUI();
  }

  function renderCharts(o) {
    var labels = [];
    for (var t = 0; t <= o.T; t++) labels.push('t=' + t);
    Charts.cashflow($('chart-cf'), { labels: labels, net: o.cf.all.net, cum: o.cf.all.cum, unit: '万元' });
    renderSensPanel();
  }

  /* ---------------- 报表模型 ---------------- */
  function C(v, fmt) { return { v: v, fmt: fmt || 'n2' }; }
  function cellText(c) {
    if (!c) return '';
    if (c.v == null) return '';
    if (typeof c.v === 'string') return c.v;
    if (!isFinite(c.v)) return '';
    switch (c.fmt) {
      case 'pct1': return (c.v * 100).toFixed(1) + '%';
      case 'pct2': return (c.v * 100).toFixed(2) + '%';
      case 'x2': return c.v.toFixed(2);
      case 'yr': return c.v.toFixed(2);
      case 'n1': return c.v.toFixed(1);
      case 'n0': return c.v.toFixed(0);
      case 't': return String(c.v);
      default: return fmtNum(c.v, 2);
    }
  }
  function xlsxCellVal(c) {
    if (!c || c.v == null) return null;
    if (typeof c.v === 'string') return c.v;
    if (!isFinite(c.v)) return null;
    var v = c.v;
    if (c.fmt === 'pct1' || c.fmt === 'pct2') v = v * 100;
    return Math.round(v * 1e4) / 1e4;
  }
  function row(no, name, cells, cls) { return { no: no, name: name, cells: cells || [], cls: cls || '' }; }
  function totalOf(arr, from, to) { var s = 0; for (var i = from; i <= to; i++) s += (arr && arr[i]) || 0; return s; }
  function mkHeader(opt) {
    var top = [], bottom = [];
    top.push({ t: '序号', rowspan: 2 });
    top.push({ t: opt.nameLabel || '项目', rowspan: 2 });
    if (opt.total) top.push({ t: '合计', rowspan: 2 });
    (opt.extraBefore || []).forEach(function (t) { top.push({ t: t, rowspan: 2 }); });
    (opt.groups || []).forEach(function (g) { if (g.span > 0) top.push({ t: g.label, colspan: g.span, cls: 'grp-h' }); });
    (opt.extraAfter || []).forEach(function (t) { top.push({ t: t, rowspan: 2 }); });
    opt.yearLabels.forEach(function (yl) { bottom.push({ t: yl }); });
    if (!bottom.length) return [top];
    return [top, bottom];
  }
  function flatHeaderOf(opt) {
    var h = ['序号', opt.nameLabel || '项目'];
    if (opt.total) h.push('合计');
    (opt.extraBefore || []).forEach(function (t) { h.push(t); });
    opt.yearLabels.forEach(function (yl) { h.push(yl); });
    (opt.extraAfter || []).forEach(function (t) { h.push(t); });
    return h;
  }
  // 指标项（null → 说明文字）
  function payCell(v) { return v == null ? C('计算期内未回收', 't') : C(v, 'yr'); }
  function irrCell(v) { return v == null ? C('无法求解', 't') : C(v, 'pct2'); }
  function npvCell(v) { return v == null ? C('—', 't') : C(v, 'n2'); }

  function buildModel(id) {
    var o = state.out, inp = state.inputs;
    var m = o.m, n = o.n, T = o.T;
    var load = inp.base.loads;
    var prodSpan = 0;
    for (var pk = 1; pk <= n; pk++) { if (load[pk - 1] < 1 - 1e-9) prodSpan++; else break; }

    function calIdx() { var a = []; for (var i = 1; i <= T; i++) a.push(i); return a; }
    function opIdx() { var a = []; for (var k = 1; k <= n; k++) a.push(m + k); return a; }
    function calGroups() {
      var g = [{ label: '建设期', span: m }];
      if (prodSpan > 0) g.push({ label: '投产期', span: prodSpan });
      if (n - prodSpan > 0) g.push({ label: '达产期', span: n - prodSpan });
      return g;
    }
    function opGroups() {
      var g = [];
      if (prodSpan > 0) g.push({ label: '投产期', span: prodSpan });
      if (n - prodSpan > 0) g.push({ label: '达产期', span: n - prodSpan });
      return g;
    }
    function blankRow(no, name, cols) {
      var cells = [];
      for (var i = 0; i < cols; i++) cells.push(null);
      return row(no, name, cells, 'sub');
    }

    /* ========== 附表1 ========== */
    if (id === 't1') {
      var inv = o.inv;
      function sh(v) { return C(inv.total > 1e-9 ? v / inv.total : 0, 'pct2'); }
      var rows1 = [];
      rows1.push(row('1', '第一部分：工程费用', [C(inv.buildTotal), C(inv.equipTotal), C(inv.installTotal), null, C(inv.engineering), sh(inv.engineering)]));
      inv.items.forEach(function (it, idx) {
        rows1.push(row('1.' + (idx + 1), it.name, [C(it.build), C(it.equip), C(it.install), null, C(it.total), sh(it.total)]));
      });
      rows1.push(row('2', '第二部分：其他费用', [null, null, null, C(inv.other.total), C(inv.other.total), sh(inv.other.total)]));
      rows1.push(row('2.1', '土地征用费', [null, null, null, C(inv.other.land), C(inv.other.land), sh(inv.other.land)]));
      rows1.push(row('2.2', '开办费', [null, null, null, C(inv.other.startup), C(inv.other.startup), sh(inv.other.startup)]));
      rows1.push(row('2.3', '专利技术使用费', [null, null, null, C(inv.other.patent), C(inv.other.patent), sh(inv.other.patent)]));
      var sub12 = inv.engineering + inv.other.total;
      rows1.push(row('', '第一、二部分费用合计', [null, null, null, null, C(sub12), sh(sub12)], 'sub'));
      rows1.push(row('3', '预备费用', [null, null, null, C(inv.reserves), C(inv.reserves), sh(inv.reserves)]));
      rows1.push(row('3.1', '基本预备费', [null, null, null, C(inv.basicReserve), C(inv.basicReserve), sh(inv.basicReserve)]));
      rows1.push(row('3.2', '涨价预备费', [null, null, null, C(inv.priceReserve), C(inv.priceReserve), sh(inv.priceReserve)]));
      rows1.push(row('4', '建设投资合计（1+2+3）', [null, null, null, null, C(inv.total), C(1, 'pct2')], 'total'));
      var fh1 = ['序号', '工程或费用名称', '建筑工程费', '设备购置费', '安装工程费', '其他费用', '合计', '占总值比'];
      return {
        name: '附表1 建设投资估算表', title: '附表1：建设投资估算表（单位：万元）',
        header: [[{ t: '序号' }, { t: '工程或费用名称' }, { t: '建筑工程费' }, { t: '设备购置费' }, { t: '安装工程费' }, { t: '其他费用' }, { t: '合计' }, { t: '占总值比' }]],
        rows: rows1, flatHeader: fh1,
        note: '建筑工程费 = 工程量 × 单价；安装工程费 = 设备购置费 × 安装费率；基本预备费 =（工程费用 + 其他费用）× 基本预备费率；涨价预备费 = 工程费用 × 涨价预备费率。'
      };
    }

    /* ========== 附表2 ========== */
    if (id === 't2') {
      var wc = o.wc, wd = inp.wcDays;
      var yrs = opIdx(), yl = yrs.map(String);
      var opt2 = { yearLabels: yl, groups: opGroups(), extraBefore: ['最低周转天数', '周转次数'], nameLabel: '项目 \\ 年份' };
      var rows2 = [];
      function yarr(arr) { return yrs.map(function (i) { return C(arr[i - m]); }); }
      function wRow(no, name, days, arr) {
        return row(no, name, [C(days, 'n1'), C(360 / days, 'x2')].concat(yarr(arr)));
      }
      rows2.push(row('1', '流动资产', [null, null].concat(yarr(wc.currentAssets))));
      rows2.push(wRow('1.1', '应收账款', wd.receivable, wc.receivable));
      rows2.push(row('1.2', '存货', [null, null].concat(yarr(wc.inventory))));
      rows2.push(wRow('1.2.1', '原材料', wd.raw, wc.raw));
      rows2.push(wRow('1.2.2', '燃料动力', wd.fuel, wc.fuelInv));
      rows2.push(wRow('1.2.3', '在产品', wd.wip, wc.wip));
      rows2.push(wRow('1.2.4', '产成品', wd.finished, wc.finished));
      rows2.push(wRow('1.3', '现金', wd.cash, wc.cash));
      rows2.push(row('2', '流动负债', [null, null].concat(yarr(wc.currentLiab))));
      rows2.push(wRow('2.1', '应付账款', wd.payable, wc.payable));
      rows2.push(row('3', '流动资金', [null, null].concat(yarr(wc.wc))));
      rows2.push(row('4', '流动资金本年增加额', [null, null].concat(yarr(wc.wcIncrease))));
      rows2.push(row('5', '流动资金借款（当年新增）', [null, null].concat(yarr(wc.wcLoanIncrease))));
      rows2.push(row('6', '流动资金利息', [null, null].concat(yarr(wc.wcInterest))));
      return {
        name: '附表2 流动资金估算表', title: '附表2：流动资金估算表（单位：万元）',
        header: mkHeader(opt2), rows: rows2, flatHeader: flatHeaderOf(opt2),
        note: '周转次数 = 360 ÷ 最低周转天数；应收账款 = 年经营成本 ÷ 周转次数；在产品 =（外购原材料 + 燃料动力 + 工资及福利 + 修理费 + 其他费用）÷ 周转次数；产成品 = 年经营成本 ÷ 周转次数；现金 =（工资及福利 + 其他费用）÷ 周转次数；应付账款 =（外购原材料 + 燃料动力）÷ 周转次数；流动资金 = 流动资产 − 流动负债。'
      };
    }

    /* ========== 附表3 ========== */
    if (id === 't3') {
      var ln3 = o.loan, y3 = calIdx(), yl3 = y3.map(String);
      var opt3 = { total: true, yearLabels: yl3, groups: calGroups(), nameLabel: '项目 \\ 年份' };
      var repaid = [0];
      for (var i3 = 1; i3 <= T; i3++) repaid[i3] = ln3.repay[i3] + ln3.paid[i3];
      var rows3 = [];
      function r3(no, name, arr, withTotal) {
        var cells = [withTotal ? C(totalOf(arr, 1, T)) : null];
        for (var i = 1; i <= T; i++) cells.push(arr ? C(arr[i]) : null);
        return row(no, name, cells);
      }
      rows3.push(blankRow('1', '借款及还本付息', T + 1));
      rows3.push(r3('1.1', '年初借款本息和', ln3.begin, false));
      rows3.push(r3('1.2', '当期借款', ln3.draw, true));
      rows3.push(r3('1.3', '当期应计利息', ln3.interest, true));
      rows3.push(r3('1.4', '当期还本付息', repaid, true));
      rows3.push(r3('1.4.1', '其中：还本', ln3.repay, true));
      rows3.push(r3('1.4.2', '付息', ln3.paid, true));
      rows3.push(r3('1.5', '期末借款余额', ln3.balance, false));
      var netP = [0], dep3 = [0], am3 = [0], src3 = [0];
      for (var i3b = 1; i3b <= T; i3b++) {
        if (i3b > m) {
          var k3 = i3b - m;
          netP[i3b] = o.op.afterTax[k3];
          dep3[i3b] = o.dep.byYear[k3];
          am3[i3b] = o.amort.byYear[k3];
        } else { netP[i3b] = 0; dep3[i3b] = 0; am3[i3b] = 0; }
        src3[i3b] = netP[i3b] + dep3[i3b] + am3[i3b];
      }
      rows3.push(r3('2', '偿还借款本金资金来源', src3, true));
      rows3.push(r3('2.1', '净利润', netP, true));
      rows3.push(r3('2.2', '折旧', dep3, true));
      rows3.push(r3('2.3', '摊销', am3, true));
      var icrRow = [null], dscrRow = [null];
      for (var i3c = 1; i3c <= T; i3c++) {
        if (i3c > m) {
          var k3c = i3c - m;
          icrRow.push(o.ind.icr[k3c] == null ? null : C(o.ind.icr[k3c], 'x2'));
          dscrRow.push(o.ind.dscr[k3c] == null ? null : C(o.ind.dscr[k3c], 'x2'));
        } else { icrRow.push(null); dscrRow.push(null); }
      }
      rows3.push(row('', '利息备付率', icrRow, 'sub'));
      rows3.push(row('', '偿债备付率', dscrRow, 'sub'));
      return {
        name: '附表3 借款还本付息表', title: '附表3：借款还本付息表（单位：万元；长期借款利率 ' + (inp.base.longLoanRate * 100).toFixed(2) + '%）',
        header: mkHeader(opt3), rows: rows3, flatHeader: flatHeaderOf(opt3),
        note: '建设期利息按“当年借款全年计息”计入借款本金；运营期应计利息 = 年初余额 × 利率；还本方式：' + (inp.loan.method === 'equalPayment' ? '等额本息' : '等额本金') + '（还款起始：运营第 ' + inp.loan.repayStartOpYear + ' 年，年限 ' + inp.loan.repayYears + ' 年）。利息备付率 = 息税前利润 ÷ 当期应付利息；偿债备付率 =（税后利润 + 折旧 + 摊销 + 利息支出）÷（当期还本 + 利息支出）。'
      };
    }

    /* ========== 附表4 ========== */
    if (id === 't4') {
      var f4 = o.f4, y4 = calIdx(), yl4 = y4.map(String);
      var opt4 = { total: true, yearLabels: yl4, groups: calGroups(), nameLabel: '项目 \\ 年份' };
      var total4 = [];
      for (var i4 = 1; i4 <= T; i4++) total4[i4] = f4.cap[i4] + f4.debt[i4];
      function r4(no, name, arr) {
        var cells = [C(totalOf(arr, 1, T))];
        for (var i = 1; i <= T; i++) cells.push(C(arr[i]));
        return row(no, name, cells);
      }
      var rows4 = [
        r4('1', '资金总额', f4.total),
        r4('1.1', '建设投资', f4.totalInv),
        r4('1.2', '建设期利息', f4.totalInt),
        r4('1.3', '流动资金', f4.totalWc),
        r4('2', '资金筹措', total4),
        r4('2.1', '项目资本金', f4.cap),
        r4('2.1.1', '用于建设投资', f4.capInv),
        r4('2.1.2', '用于流动资金', f4.capWc),
        r4('2.2', '债务资金', f4.debt),
        r4('2.2.1', '用于建设投资', f4.debtInv),
        r4('2.2.2', '用于建设期利息', f4.debtInt),
        r4('2.2.3', '用于流动资金', f4.debtWc)
      ];
      return {
        name: '附表4 投资使用计划与资金筹措表', title: '附表4：投资使用计划与资金筹措表（单位：万元）',
        header: mkHeader(opt4), rows: rows4, flatHeader: flatHeaderOf(opt4),
        note: '建设投资按年度分配比例分年投入；各年借款 = 该年建设投资 × 借款比例；建设期利息 =（以前年度累计借款本息 + 当年借款）× 固定资产借款利率；流动资金按本年增加额分年投入，其中借款比例 ' + (inp.funding.workingLoanRatio * 100).toFixed(0) + '%。'
      };
    }

    /* ========== 附表5 ========== */
    if (id === 't5') {
      var y5 = opIdx(), yl5 = y5.map(String);
      var opt5 = { yearLabels: yl5, groups: opGroups(), extraBefore: ['原值', '折旧年限', '残值率'], nameLabel: '项目 \\ 年份' };
      var rows5 = [];
      var methodName = { straight: '平均年限法', doubleDeclining: '双倍余额递减法', sumDigits: '年数总和法' };
      o.dep.cats.forEach(function (cat, idx) {
        var n0 = String(idx + 1);
        var head = [C(cat.original), C(cat.life, 'n0'), C(cat.residualRate, 'pct1')];
        var nulls = [null, null, null];
        function yc(arr) { return y5.map(function (i) { return C(arr[i - m]); }); }
        rows5.push(row(n0, cat.name + '（' + methodName[cat.method] + '）', head.concat(y5.map(function () { return null; }))));
        rows5.push(row(n0 + '.1', '折旧费', nulls.concat(yc(cat.dep))));
        rows5.push(row(n0 + '.2', '净值', nulls.concat(yc(cat.net))));
      });
      rows5.push(row('4', '固定资产合计', [C(o.dep.totalOriginal), null, null].concat(y5.map(function () { return null; })), 'sub'));
      rows5.push(row('4.1', '折旧费合计', [null, null, null].concat(y5.map(function (i) { return C(o.dep.byYear[i - m]); })), 'total'));
      rows5.push(row('4.2', '净值合计', [null, null, null].concat(y5.map(function (i) { return C(o.dep.netByYear[i - m]); })), 'sub'));
      return {
        name: '附表5 固定资产折旧表', title: '附表5：固定资产折旧估算表（单位：万元）',
        header: mkHeader(opt5), rows: rows5, flatHeader: flatHeaderOf(opt5),
        note: '房屋及建筑物原值 = 建筑工程费 + 预备费 + 建设期利息；设备及安装原值 = 设备购置费 + 安装工程费；土地征用费原值 = 土地征用费。支持平均年限法 / 双倍余额递减法（最后两年改直线并扣残值）/ 年数总和法。'
      };
    }

    /* ========== 附表6 ========== */
    if (id === 't6') {
      var y6 = opIdx(), yl6 = y6.map(String);
      var opt6 = { yearLabels: yl6, groups: opGroups(), extraBefore: ['原值', '摊销年限'], nameLabel: '项目 \\ 年份' };
      var am = o.amort;
      function yc6(arr) { return y6.map(function (i) { return C(arr[i - m]); }); }
      var nl = [null, null];
      var rows6 = [
        row('1', '无形资产（专利技术使用费）', [C(am.intangible.original), C(am.intangible.life, 'n0')].concat(y6.map(function () { return null; }))),
        row('1.1', '摊销费', nl.concat(yc6(am.intangible.amort))),
        row('1.2', '净值', nl.concat(yc6(am.intangible.net))),
        row('2', '其他资产（开办费）', [C(am.otherAsset.original), C(am.otherAsset.life, 'n0')].concat(y6.map(function () { return null; }))),
        row('2.1', '摊销费', nl.concat(yc6(am.otherAsset.amort))),
        row('2.2', '净值', nl.concat(yc6(am.otherAsset.net))),
        row('3', '无形资产及其他资产合计', [C(am.totalOriginal), null].concat(y6.map(function () { return null; })), 'sub'),
        row('3.1', '摊销合计', nl.concat(yc6(am.byYear)), 'total'),
        row('3.2', '净值合计', nl.concat(yc6(am.netByYear)), 'sub')
      ];
      return {
        name: '附表6 无形及其他资产摊销表', title: '附表6：无形资产及其他资产摊销表（单位：万元）',
        header: mkHeader(opt6), rows: rows6, flatHeader: flatHeaderOf(opt6),
        note: '年摊销费 = 原值 ÷ 摊销年限；无形资产 = 专利技术使用费；其他资产 = 开办费。'
      };
    }

    /* ========== 附表7 ========== */
    if (id === 't7') {
      var op = o.op, y7 = opIdx(), yl7 = y7.map(String);
      var opt7 = { total: true, yearLabels: yl7, groups: opGroups(), nameLabel: '项目 \\ 年份' };
      function yc7(arr) { return y7.map(function (i) { return C(arr[i - m]); }); }
      function r7(no, name, arr, withTotal) {
        var cells = [withTotal === false ? null : C(totalOf(arr, 1, n))];
        for (var k = 1; k <= n; k++) cells.push(C(arr ? arr[k] : null));
        return row(no, name, cells);
      }
      // 长期借款利息（按运营年）
      var longInt = [0];
      for (var k7 = 1; k7 <= n; k7++) longInt[k7] = o.loan.paid[m + k7];
      var rows7 = [];
      var loadCells = [null];
      for (var k7b = 0; k7b < n; k7b++) loadCells.push(C(load[k7b], 'pct1'));
      rows7.push(row('', '生产负荷（%）', loadCells, 'sub'));
      rows7.push(r7('1', '外购原材料', op.material));
      rows7.push(r7('2', '外购燃料动力', op.fuel));
      rows7.push(r7('3', '工资及福利费', op.wage));
      rows7.push(r7('4', '修理费', op.repair));
      rows7.push(r7('5', '折旧费', o.dep.byYear));
      rows7.push(r7('6', '摊销费', o.amort.byYear));
      rows7.push(r7('7', '利息支出', op.interestExpense));
      rows7.push(r7('7.1', '长期借款利息', longInt));
      rows7.push(r7('7.2', '流动资金利息', o.wc.wcInterest));
      rows7.push(r7('8', '其他费用', op.otherCost));
      rows7.push(r7('9', '总成本费用', op.totalCost));
      rows7.push(r7('9.1', '固定成本', op.fixedCost));
      rows7.push(r7('9.2', '可变成本', op.variableCost));
      rows7.push(r7('9.3', '经营成本', op.operatingCost));
      var bepCells = [null];
      for (var k7c = 1; k7c <= n; k7c++) bepCells.push(op.bep[k7c] == null ? null : C(op.bep[k7c], 'pct2'));
      rows7.push(row('10', '盈亏平衡点（%）', bepCells, 'sub'));
      return {
        name: '附表7 总成本费用估算表', title: '附表7：总成本费用估算表（单位：万元）',
        header: mkHeader(opt7), rows: rows7, flatHeader: flatHeaderOf(opt7),
        note: '外购原材料 / 燃料动力 = 年设计产量 × 单位成本 × 生产负荷；工资及福利费 = 员工人数 × 人均年工资 × 生产负荷；修理费 = 折旧费 × 修理费率；其他费用 =（外购原材料 + 燃料动力 + 工资及福利费）× 综合费率；固定成本 = 修理费 + 折旧费 + 摊销费 + 利息支出；盈亏平衡点 = 固定成本 ÷（营业收入 − 营业税金及附加 − 可变成本）。'
      };
    }

    /* ========== 附表8 ========== */
    if (id === 't8') {
      var op8 = o.op, y8 = opIdx(), yl8 = y8.map(String);
      var opt8 = { total: true, yearLabels: yl8, groups: opGroups(), nameLabel: '项目 \\ 年份' };
      function r8(no, name, arr) {
        var cells = [C(totalOf(arr, 1, n))];
        for (var k = 1; k <= n; k++) cells.push(C(arr[k]));
        return row(no, name, cells);
      }
      var rows8 = [];
      var lc8 = [null];
      for (var k8 = 0; k8 < n; k8++) lc8.push(C(load[k8], 'pct1'));
      rows8.push(row('', '生产负荷（%）', lc8, 'sub'));
      rows8.push(r8('1', '营业收入', op8.revenue));
      rows8.push(r8('2', '营业税金及附加', op8.taxSurcharge));
      rows8.push(r8('2.1', '增值税（' + (inp.base.vatRate * 100).toFixed(1) + '%）', op8.vat));
      rows8.push(r8('2.2', '城市维护建设税（' + (inp.base.urbanTaxRate * 100).toFixed(1) + '%）', op8.urban));
      rows8.push(r8('2.3', '教育费附加（' + (inp.base.eduTaxRate * 100).toFixed(1) + '%）', op8.edu));
      return {
        name: '附表8 营业收入、营业税金及附加表', title: '附表8：营业收入、营业税金及附加表（单位：万元）',
        header: mkHeader(opt8), rows: rows8, flatHeader: flatHeaderOf(opt8),
        note: '营业收入 = 设计产量 × 产品单价 × 生产负荷；增值税 =（营业收入 − 外购原材料 − 外购燃料动力）× 增值税率 ÷（1 + 增值税率）；城市维护建设税 / 教育费附加 = 增值税 × 对应税率；营业税金及附加 = 增值税 + 城市维护建设税 + 教育费附加。'
      };
    }

    /* ========== 附表9 ========== */
    if (id === 't9') {
      var op9 = o.op, y9 = opIdx(), yl9 = y9.map(String);
      var opt9 = { total: true, yearLabels: yl9, groups: opGroups(), nameLabel: '项目 \\ 年份' };
      function r9(no, name, arr, withTotal) {
        var cells = [withTotal === false ? null : C(totalOf(arr, 1, n))];
        for (var k = 1; k <= n; k++) cells.push(C(arr[k]));
        return row(no, name, cells);
      }
      var rows9 = [];
      var lc9 = [null];
      for (var k9 = 0; k9 < n; k9++) lc9.push(C(load[k9], 'pct1'));
      rows9.push(row('', '生产负荷（%）', lc9, 'sub'));
      rows9.push(r9('1', '营业收入', op9.revenue));
      rows9.push(r9('2', '营业税金及附加', op9.taxSurcharge));
      rows9.push(r9('3', '总成本费用', op9.totalCost));
      rows9.push(r9('4', '利润总额（1-2-3）', op9.profit));
      rows9.push(r9('5', '所得税', op9.incomeTax));
      rows9.push(r9('6', '税后利润（4-5）', op9.afterTax));
      rows9.push(r9('7', '可供分配利润', op9.afterTax));
      rows9.push(r9('7.1', '盈余公积金', op9.reserve));
      rows9.push(r9('7.2', '盈余公益金', op9.publicFund));
      rows9.push(r9('7.3', '未分配利润（7-7.1-7.2）', op9.undistributed));
      rows9.push(r9('8', '累计未分配利润', op9.cumUndistributed, false));
      return {
        name: '附表9 损益表', title: '附表9：损益表（单位：万元）',
        header: mkHeader(opt9), rows: rows9, flatHeader: flatHeaderOf(opt9),
        note: '利润总额 = 营业收入 − 营业税金及附加 − 总成本费用；所得税按税法口径：亏损年不缴税、亏损向后结转弥补（最长 5 年），所得税 = max(0, 应纳税所得额) × 所得税率（' + (inp.base.incomeTaxRate * 100).toFixed(1) + '%）；盈余公积金 / 公益金按 max(0, 税后利润) 的 ' + (inp.distribution.reserveRate * 100).toFixed(1) + '% / ' + (inp.distribution.publicRate * 100).toFixed(1) + '% 提取。'
      };
    }

    /* ========== 附表10 ========== */
    if (id === 't10') {
      var fn = o.fund, y10 = calIdx(), yl10 = y10.map(String);
      var opt10 = { total: true, yearLabels: yl10, groups: calGroups(), nameLabel: '项目 \\ 年份' };
      function r10(no, name, arr, withTotal) {
        var cells = [withTotal === false ? null : C(totalOf(arr, 1, T))];
        for (var i = 1; i <= T; i++) cells.push(C(arr ? arr[i] : null));
        return row(no, name, cells);
      }
      var rows10 = [];
      var lc10 = [null];
      for (var i10 = 1; i10 <= T; i10++) lc10.push(i10 > m ? C(load[i10 - m - 1], 'pct1') : null);
      rows10.push(row('', '生产负荷（%）', lc10, 'sub'));
      rows10.push(r10('1', '资金来源', fn.src.total));
      rows10.push(r10('1.1', '利润总额', fn.src.profit));
      rows10.push(r10('1.2', '折旧费', fn.src.dep));
      rows10.push(r10('1.3', '摊销费', fn.src.amort));
      rows10.push(r10('1.4', '固定资产借款（长期借款）', fn.src.fixedLoan));
      rows10.push(r10('1.5', '流动资金借款', fn.src.wcLoan));
      rows10.push(r10('1.6', '自有资金', fn.src.own));
      rows10.push(r10('1.7', '回收固定资产余值', fn.src.salvage));
      rows10.push(r10('1.8', '回收流动资金', fn.src.wcRecover));
      rows10.push(r10('2', '资金应用', fn.use.total));
      rows10.push(r10('2.1', '建设投资', fn.use.inv));
      rows10.push(r10('2.2', '建设期利息', fn.use.interest));
      rows10.push(r10('2.3', '流动资金', fn.use.wcInc));
      rows10.push(r10('2.4', '所得税', fn.use.incomeTax));
      rows10.push(r10('2.5', '长期借款本金偿还', fn.use.repay));
      rows10.push(r10('3', '盈余资金', fn.surplus));
      rows10.push(r10('4', '累计盈余资金', fn.cumSurplus, false));
      return {
        name: '附表10 资金来源与运用表', title: '附表10：资金来源与运用表（单位：万元）',
        header: mkHeader(opt10), rows: rows10, flatHeader: flatHeaderOf(opt10),
        note: '资金来源 = 利润总额 + 折旧费 + 摊销费 + 固定资产借款（含建设期利息）+ 流动资金借款（当年新增）+ 自有资金 + 回收固定资产余值（末年）+ 回收流动资金（末年）；资金应用 = 建设投资 + 建设期利息 + 流动资金（本年增加额）+ 所得税 + 长期借款本金偿还；盈余资金 = 资金来源 − 资金应用；累计盈余资金逐年累加。'
      };
    }

    /* ========== 附表11-1 / 11-2 ========== */
    if (id === 't11-1' || id === 't11-2') {
      var isAll = id === 't11-1';
      var cf = isAll ? o.cf.all : o.cf.equity;
      var tLabels = [];
      for (var t = 0; t <= T; t++) tLabels.push('t=' + t);
      var opt11 = { total: true, yearLabels: tLabels, groups: [{ label: '建设期', span: m }, { label: '运营期', span: n + 1 }], nameLabel: '项目 \\ 时点' };
      function r11(no, name, arr, withTotal) {
        var cells = [withTotal === false ? null : C(totalOf(arr, 0, T))];
        for (var tt = 0; tt <= T; tt++) cells.push(C(arr[tt]));
        return row(no, name, cells);
      }
      var rows11 = [];
      var lc11 = [null];
      for (var t11 = 0; t11 <= T; t11++) lc11.push(t11 >= m + 1 ? C(load[t11 - m - 1], 'pct1') : null);
      rows11.push(row('', '生产负荷（%）', lc11, 'sub'));
      if (isAll) {
        rows11.push(r11('1', '现金流入', cf.inflow.total));
        rows11.push(r11('1.1', '营业收入', cf.inflow.revenue));
        rows11.push(r11('1.2', '回收固定资产余值', cf.inflow.salvage));
        rows11.push(r11('1.3', '回收流动资金', cf.inflow.wcRecover));
        rows11.push(r11('2', '现金流出', cf.outflow.total));
        rows11.push(r11('2.1', '建设投资', cf.outflow.inv));
        rows11.push(r11('2.2', '流动资金', cf.outflow.wc));
        rows11.push(r11('2.3', '经营成本', cf.outflow.opCost));
        rows11.push(r11('2.4', '营业税金及附加', cf.outflow.tax));
        rows11.push(r11('2.5', '所得税', cf.outflow.incomeTax));
        rows11.push(r11('3', '净现金流量', cf.net));
        rows11.push(r11('4', '累计净现金流量', cf.cum, false));
        rows11.push(r11('5', '所得税前净现金流量', cf.preNet));
        rows11.push(r11('6', '所得税前累计净现金流量', cf.preCum, false));
      } else {
        rows11.push(r11('1', '现金流入', cf.inflow.total));
        rows11.push(r11('1.1', '营业收入', cf.inflow.revenue));
        rows11.push(r11('1.2', '回收固定资产余值', cf.inflow.salvage));
        rows11.push(r11('1.3', '回收流动资金', cf.inflow.wcRecover));
        rows11.push(r11('2', '现金流出', cf.outflow.total));
        rows11.push(r11('2.1', '项目资本金', cf.outflow.capital));
        rows11.push(r11('2.2', '借款本金偿还', cf.outflow.repay));
        rows11.push(r11('2.3', '借款利息支付', cf.outflow.interest));
        rows11.push(r11('2.4', '经营成本', cf.outflow.opCost));
        rows11.push(r11('2.5', '营业税金及附加', cf.outflow.tax));
        rows11.push(r11('2.6', '所得税', cf.outflow.incomeTax));
        rows11.push(r11('3', '净现金流量', cf.net));
        rows11.push(r11('4', '累计净现金流量', cf.cum, false));
        rows11.push(r11('5', '所得税前净现金流量', cf.preNet));
        rows11.push(r11('6', '所得税前累计净现金流量', cf.preCum, false));
      }
      var pre = isAll ? o.ind.allPre : o.ind.eqPre;
      var post = isAll ? o.ind.allPost : o.ind.eqPost;
      var indT = {
        title: '指标计算', head: ['指标', '所得税前', '所得税后'],
        rows: [
          { name: '静态投资回收期（年）', cells: [payCell(pre.pt), payCell(post.pt)] },
          { name: '动态投资回收期（年）', cells: [payCell(pre.pd), payCell(post.pd)] },
          { name: '内部收益率（%）', cells: [irrCell(pre.irr), irrCell(post.irr)] },
          { name: '净现值（万元）', cells: [npvCell(pre.npv), npvCell(post.npv)] }
        ]
      };
      return {
        name: isAll ? '附表11-1 项目全部投资现金流量表' : '附表11-2 项目资本金现金流量表',
        title: (isAll ? '附表11-1：项目全部投资现金流量表' : '附表11-2：项目资本金现金流量表') + '（单位：万元）',
        header: mkHeader(opt11), rows: rows11, flatHeader: flatHeaderOf(opt11), indTable: indT,
        note: '时点约定：投资类按年初（日历年 i 的投入置于 t = i−1），经营类按年末（日历年 i 的收支置于 t = i）；回收固定资产余值（期末固定资产净值合计）与回收流动资金（期末流动资金余额）计入末年 t = ' + T + '。净现值按基准收益率 ' + (inp.base.benchmarkRate * 100).toFixed(2) + '% 折现；IRR 无解显示“无法求解”，回收期超出计算期显示“计算期内未回收”。'
      };
    }

    /* ========== 附表12 ========== */
    if (id === 't12') {
      var bs = o.bs, y12 = calIdx(), yl12 = y12.map(String);
      var opt12 = { yearLabels: yl12, groups: calGroups(), nameLabel: '项目 \\ 年份' };
      function r12(no, name, arr, fmt) {
        var cells = [];
        for (var i = 1; i <= T; i++) cells.push(arr[i] == null ? null : C(arr[i], fmt));
        return row(no, name, cells);
      }
      var rows12 = [];
      var lc12 = [null];
      for (var i12 = 1; i12 <= T; i12++) lc12.push(i12 > m ? C(load[i12 - m - 1], 'pct1') : null);
      rows12.push(row('', '生产负荷（%）', lc12, 'sub'));
      rows12.push(r12('1', '资产', bs.totalAssets));
      rows12.push(r12('1.1', '流动资产总额', bs.currentAssets));
      rows12.push(r12('1.1.1', '应收账款', bs.receivable));
      rows12.push(r12('1.1.2', '存货', bs.inventory));
      rows12.push(r12('1.1.3', '现金', bs.cash));
      rows12.push(r12('1.1.4', '累计盈余资金', bs.cumSurplusUsed));
      rows12.push(r12('1.2', '固定资产净值', bs.fixedNet));
      rows12.push(r12('1.3', '无形及其他资产净值', bs.intangibleNet));
      rows12.push(r12('1.4', '在建工程', bs.cip));
      rows12.push(r12('2', '负债及所有者权益', bs.totalLE));
      rows12.push(r12('2.1', '流动负债总额', bs.currentLiab));
      rows12.push(r12('2.1.1', '应付账款', bs.payable));
      rows12.push(r12('2.1.2', '流动资金借款', bs.wcLoan));
      rows12.push(r12('2.2', '长期借款', bs.longLoan));
      rows12.push(r12('2.3', '所有者权益', bs.equity));
      rows12.push(r12('2.3.1', '累计资本金', bs.capital));
      rows12.push(r12('2.3.2', '累计盈余公积金', bs.cumReserve));
      rows12.push(r12('2.3.3', '累计盈余公益金', bs.cumPublic));
      rows12.push(r12('2.3.4', '累计未分配利润', bs.cumUndist));
      rows12.push(r12('', '资产负债率（%）', bs.debtRatio, 'pct2'));
      rows12.push(r12('', '流动比率', bs.currentRatio, 'x2'));
      rows12.push(r12('', '速动比率', bs.quickRatio, 'x2'));
      var maxDiff = 0;
      for (var i12b = 1; i12b <= T; i12b++) maxDiff = Math.max(maxDiff, Math.abs(bs.diff[i12b]));
      var balNote = maxDiff < 1e-6 ? '平衡校验：各年 资产合计 = 负债及所有者权益合计（差额 0.00）✓' : '警告：资产负债表存在差额 ' + fmtNum(maxDiff, 4) + '，请检查输入。';
      return {
        name: '附表12 资产负债表', title: '附表12：资产负债表（单位：万元）',
        header: mkHeader(opt12), rows: rows12, flatHeader: flatHeaderOf(opt12),
        note: '资产负债表按年末时点编制；年末“累计盈余资金”在最后一年扣除回收固定资产余值与回收流动资金（与资产端呼应，避免重复计入）。' + balNote
      };
    }

    /* ========== 汇总表 ========== */
    if (id === 'sum') {
      var ind = o.ind, tot = o.totals, inv2 = o.inv;
      function srow(no, name, v, fmt, unit, note) {
        var valCell;
        if (v == null) valCell = null;
        else if (typeof v === 'string') valCell = C(v, 't');
        else valCell = C(v, fmt || 'n2');
        return { no: no, name: name, cells: [valCell, C(unit || '', 't'), C(note || '', 't')], cls: '' };
      }
      function grpRow(text, cls) { return { no: '', name: text, cells: [], cls: cls || 'grp' }; }
      var noteOf = function (st) { return st[1]; };
      var ic = inp.base.benchmarkRate, bPt = inp.base.benchmarkPt, bPD = inp.base.benchmarkPD;
      function indBlock(prefix, label, d) {
        var arr = [];
        arr.push(srow(prefix, label, null));
        var ji = judgeIrr(d.irr, ic), jn = judgeNpv(d.npv), jpt = judgePay(d.pt, bPt), jpd = judgePay(d.pd, bPD);
        arr.push(srow(prefix + '.1', '内部收益率（%）', d.irr == null ? '无法求解' : d.irr * 100, 'n2', '%', '基准收益率 ' + (ic * 100).toFixed(1) + '% · ' + ji[1]));
        arr.push(srow(prefix + '.2', '净现值（万元）', d.npv, 'n2', '万元', '基准折现率 ' + (ic * 100).toFixed(1) + '% · ' + jn[1]));
        arr.push(srow(prefix + '.3', '静态投资回收期（年）', d.pt == null ? '计算期内未回收' : d.pt, 'n2', '年', '基准 ' + bPt + ' 年 · ' + jpt[1]));
        arr.push(srow(prefix + '.4', '动态投资回收期（年）', d.pd == null ? '计算期内未回收' : d.pd, 'n2', '年', '基准 ' + bPD + ' 年 · ' + jpd[1]));
        return arr;
      }
      var rowsS = [];
      rowsS.push(grpRow('一、经济数据'));
      rowsS.push(srow('1', '总投资', ind.totalInvestment, 'n2', '万元', ''));
      rowsS.push(srow('1.1', '建设投资', ind.constructionInvestment, 'n2', '万元', ''));
      rowsS.push(srow('1.1.1', '建筑工程', inv2.buildTotal, 'n2', '万元', ''));
      rowsS.push(srow('1.1.2', '设备及安装工程', inv2.equipTotal + inv2.installTotal, 'n2', '万元', ''));
      rowsS.push(srow('1.1.3', '预备费', inv2.reserves, 'n2', '万元', ''));
      rowsS.push(srow('1.1.4', '其他费用', inv2.other.total, 'n2', '万元', ''));
      rowsS.push(srow('1.2', '建设期利息', ind.constructionInterest, 'n2', '万元', ''));
      rowsS.push(srow('1.3', '流动资金', ind.wcFinal, 'n2', '万元', '期末余额'));
      rowsS.push(srow('2', '项目资金来源', ind.totalInvestment, 'n2', '万元', '合计'));
      rowsS.push(srow('2.1', '资本金', ind.totalEquity, 'n2', '万元', '合计'));
      rowsS.push(srow('2.2', '建设投资借款', o.loan.totalBorrow, 'n2', '万元', '用于建设投资'));
      rowsS.push(srow('2.3', '流动资金借款', o.wc.wcLoanBalance[n], 'n2', '万元', '期末余额'));
      rowsS.push(srow('3', '营业收入', tot.revenue, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('4', '营业税金及附加', tot.taxSurcharge, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('4.1', '增值税', tot.vat, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('4.2', '城市维护建设税', tot.urban, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('4.3', '教育费附加', tot.edu, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('5', '总成本费用', tot.totalCost, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('5.1', '其中：固定成本', tot.fixedCost, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('5.2', '可变成本', tot.variableCost, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('5.3', '经营成本', tot.operatingCost, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('6', '利润总额', tot.profit, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('7', '所得税', tot.incomeTax, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('8', '税后利润', tot.afterTax, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('9', '提取盈余公积金', tot.reserve, 'n2', '万元', '运营期合计'));
      rowsS.push(srow('10', '提取盈余公益金', tot.publicFund, 'n2', '万元', '运营期合计'));
      rowsS.push(grpRow('二、财务评价指标'));
      rowsS.push(srow('1', '总投资收益率', ind.roi == null ? null : ind.roi * 100, 'n2', '%', '年均息税前利润 ÷ 项目总投资'));
      rowsS.push(srow('2', '资本金净利润率', ind.roe == null ? null : ind.roe * 100, 'n2', '%', '年均净利润 ÷ 项目资本金'));
      rowsS.push(srow('3', '全部投资财务指标', null));
      rowsS.push(srow('3.1', '所得税前', null));
      indBlock('3.1', '', ind.allPre).slice(1).forEach(function (r) { rowsS.push(r); });
      rowsS.push(srow('3.2', '所得税后', null));
      indBlock('3.2', '', ind.allPost).slice(1).forEach(function (r) { rowsS.push(r); });
      rowsS.push(srow('4', '资本金投资财务指标', null));
      rowsS.push(srow('4.1', '所得税前', null));
      indBlock('4.1', '', ind.eqPre).slice(1).forEach(function (r) { rowsS.push(r); });
      rowsS.push(srow('4.2', '所得税后', null));
      indBlock('4.2', '', ind.eqPost).slice(1).forEach(function (r) { rowsS.push(r); });
      rowsS.push(srow('5', '盈亏平衡点（生产能力利用率）', ind.bepNormal == null ? null : ind.bepNormal * 100, 'n2', '%', '正常年（第 ' + T + ' 年）'));
      rowsS.push(srow('6', '借款偿还期', ind.repayPeriod, 'n2', '年', '实际还本年数'));
      rowsS.push(srow('7', '利息备付率', ind.icrNormal, 'x2', '倍', '正常年'));
      rowsS.push(srow('8', '偿债备付率', ind.dscrNormal, 'x2', '倍', '正常年'));
      rowsS.push(srow('9', '资产负债率', ind.debtRatioNormal == null ? null : ind.debtRatioNormal * 100, 'n2', '%', '正常年'));
      rowsS.push(srow('10', '流动比率', ind.currentRatioNormal, 'x2', '倍', '正常年'));
      rowsS.push(srow('11', '速动比率', ind.quickRatioNormal, 'x2', '倍', '正常年'));

      // 修正 indBlock 中的行号前缀问题：统一重写指标区行号
      return {
        name: '汇总表', title: '财务评价汇总表（单位：万元）',
        header: [[{ t: '序号' }, { t: '指标名称' }, { t: '指标值' }, { t: '单位' }, { t: '备注' }]],
        rows: rowsS, flatHeader: ['序号', '指标名称', '指标值', '单位', '备注'],
        note: '经济数据为运营期合计（标注除外）；指标口径见 附表11-1 / 附表11-2 / 附表12；达标判断基准：基准收益率 ' + (ic * 100).toFixed(1) + '%、基准静态回收期 ' + bPt + ' 年、基准动态回收期 ' + bPD + ' 年（可在左侧“基础数据”修改）。'
      };
    }

    return null;
  }

  /* ---------------- 报表渲染 ---------------- */
  function renderTableModel(mdl) {
    var cols = 0;
    mdl.header[0].forEach(function (c) { cols += (c.colspan || 1); });
    var html = '<h3 class="tbl-title">' + escHtml(mdl.title) + '</h3><div class="tbl-wrap"><table class="rpt"><thead>';
    mdl.header.forEach(function (hr) {
      html += '<tr>' + hr.map(function (c) {
        return '<th' + (c.colspan ? ' colspan="' + c.colspan + '"' : '') + (c.rowspan ? ' rowspan="' + c.rowspan + '"' : '') + (c.cls ? ' class="' + c.cls + '"' : '') + '>' + escHtml(c.t) + '</th>';
      }).join('') + '</tr>';
    });
    html += '</thead><tbody>';
    mdl.rows.forEach(function (r) {
      if (r.cls === 'grp') { html += '<tr class="row-grp"><td colspan="' + cols + '">' + escHtml(r.name) + '</td></tr>'; return; }
      if (r.cls === 'subhead') { html += '<tr class="row-subhead"><td class="c-no">' + escHtml(r.no || '') + '</td><td class="c-name" colspan="' + (cols - 1) + '">' + escHtml(r.name) + '</td></tr>'; return; }
      html += '<tr' + (r.cls ? ' class="row-' + r.cls + '"' : '') + '><td class="c-no">' + escHtml(r.no || '') + '</td><td class="c-name">' + escHtml(r.name) + '</td>';
      r.cells.forEach(function (c) { html += '<td class="c-num' + (c && c.fmt === 't' ? ' c-text' : '') + '">' + escHtml(cellText(c)) + '</td>'; });
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    if (mdl.indTable) {
      html += '<h4 class="tbl-subtitle">' + escHtml(mdl.indTable.title || '指标计算') + '</h4><div class="tbl-wrap"><table class="rpt ind"><thead><tr>' +
        mdl.indTable.head.map(function (h) { return '<th>' + escHtml(h) + '</th>'; }).join('') + '</tr></thead><tbody>';
      mdl.indTable.rows.forEach(function (r) {
        html += '<tr><td class="c-name">' + escHtml(r.name) + '</td>' + r.cells.map(function (c) { return '<td class="c-num">' + escHtml(cellText(c)) + '</td>'; }).join('') + '</tr>';
      });
      html += '</tbody></table></div>';
    }
    if (mdl.note) html += '<p class="tbl-note">' + escHtml(mdl.note) + '</p>';
    return html;
  }

  var TABS = [
    { id: 'sum', label: '汇总表' },
    { id: 't1', label: '附表1 建设投资估算' },
    { id: 't2', label: '附表2 流动资金估算' },
    { id: 't3', label: '附表3 借款还本付息' },
    { id: 't4', label: '附表4 投资使用与资金筹措' },
    { id: 't5', label: '附表5 固定资产折旧' },
    { id: 't6', label: '附表6 无形及其他资产摊销' },
    { id: 't7', label: '附表7 总成本费用估算' },
    { id: 't8', label: '附表8 营业收入与税金' },
    { id: 't9', label: '附表9 损益表' },
    { id: 't10', label: '附表10 资金来源与运用' },
    { id: 't11-1', label: '附表11-1 全部投资现金流量' },
    { id: 't11-2', label: '附表11-2 资本金现金流量' },
    { id: 't12', label: '附表12 资产负债表' }
  ];

  function renderTabs() {
    $('tabs').innerHTML = TABS.map(function (t) {
      return '<button type="button" class="tab' + (state.tab === t.id ? ' active' : '') + '" data-tab="' + t.id + '">' + escHtml(t.label) + '</button>';
    }).join('');
    var mdl = buildModel(state.tab);
    if (mdl) $('table-panel').innerHTML = renderTableModel(mdl);
  }

  function updateOrigSpans(o) {
    (o.dep && o.dep.cats || []).forEach(function (cat, idx) {
      var el = paramsEl.querySelector('[data-cat-orig="' + idx + '"]');
      if (el) el.textContent = '原值 ' + fmtNum(cat.original, 2) + ' 万元';
    });
  }

  function renderResults() {
    var o = state.out, inp = state.inputs;
    renderSummary(o, inp);
    renderCharts(o);
    renderTabs();
    updateOrigSpans(o);
  }

  /* ---------------- 导出 xlsx ---------------- */
  function modelToSheet(mdl) {
    var rows = [];
    rows.push([mdl.title || mdl.name]);
    if (mdl.flatHeader) rows.push(mdl.flatHeader);
    mdl.rows.forEach(function (r) {
      if (r.cls === 'grp') { rows.push([r.name]); return; }
      if (r.cls === 'subhead') { rows.push([r.no || '', r.name]); return; }
      var line = [r.no || '', r.name];
      r.cells.forEach(function (c) { line.push(xlsxCellVal(c)); });
      rows.push(line);
    });
    if (mdl.indTable) {
      rows.push([]);
      rows.push([mdl.indTable.title || '指标计算']);
      rows.push(mdl.indTable.head);
      mdl.indTable.rows.forEach(function (r) {
        var line = [r.name];
        r.cells.forEach(function (c) { line.push(xlsxCellVal(c)); });
        rows.push(line);
      });
    }
    if (mdl.note) rows.push([mdl.note]);
    return rows;
  }

  function exportXlsx() {
    if (!state.out || (state.out.errors && state.out.errors.length)) {
      alert('当前输入有误，请先修正标红字段后再导出。');
      return;
    }
    try {
      var ids = TABS.map(function (t) { return t.id; });
      var sheets = ids.map(function (id) {
        var mdl = buildModel(id);
        return { name: mdl.name, rows: modelToSheet(mdl) };
      });
      var bytes = Xlsx.build(sheets);
      var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '项目财务分析报表.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    } catch (err) {
      alert('导出失败：' + (err && err.message ? err.message : err));
    }
  }

  /* ---------------- 恢复示例 ---------------- */
  function restoreExample() {
    state.inputs = clone(Preset);
    state.sensFactor = 'revenue';
    state.sensD = 0;
    resizePeriods();
    buildParams();
    renderDynamicLists();
    saveInputs();
    recompute();
  }

  /* ---------------- 事件绑定与初始化 ---------------- */
  function bindEvents() {
    paramsEl.addEventListener('input', onParamInput);
    paramsEl.addEventListener('change', onParamInput);

    $('btn-restore').addEventListener('click', restoreExample);
    $('btn-export').addEventListener('click', exportXlsx);

    $('tabs').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-tab]') : null;
      if (!btn) return;
      state.tab = btn.getAttribute('data-tab');
      renderTabs();
    });

    $('sens-factor').addEventListener('change', function (e) {
      state.sensFactor = e.target.value;
      state.sensD = 0;
      $('sens-slider').value = 0;
      updateSensUI();
    });
    $('sens-slider').addEventListener('input', function (e) {
      state.sensD = parseInt(e.target.value, 10) || 0;
      updateSensUI();
    });
  }

  function init() {
    paramsEl = $('params');
    var saved = loadInputs();
    state.inputs = saved || clone(Preset);
    resizePeriods();
    buildParams();
    renderDynamicLists();
    bindEvents();
    recompute();
    if (saved) setSaveState('已载入上次保存的参数');
    else setSaveState('已载入示例参数');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
