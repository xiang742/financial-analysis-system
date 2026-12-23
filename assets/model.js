/* 项目财务分析系统 · 纯计算内核（无 DOM 依赖，浏览器 / Node 通用）
   输入：inputs（参数对象，见 preset.js）
   输出：out（13 张报表数据 + 指标 + 汇总所需数据）
   口径：见 开发方案.md §3；全部基于 万元 / 年。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FinModel = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var EPS = 1e-9;

  function zeros(n) { var a = new Array(n + 1); for (var i = 0; i <= n; i++) a[i] = 0; return a; }
  function sumI(a) { var s = 0; for (var i = 1; i < a.length; i++) s += a[i]; return s; }
  function mean(a) { if (!a.length) return 0; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  /* ---------------- 指标工具 ---------------- */

  function npv(rate, cfs) {
    var s = 0;
    for (var t = 0; t < cfs.length; t++) s += cfs[t] / Math.pow(1 + rate, t);
    return s;
  }

  // 内部收益率：网格扫符号变化区间 + 二分；无解返回 null
  function irr(cfs) {
    function f(r) { return npv(r, cfs); }
    var pts = [];
    for (var r = -0.99; r < 1.0001; r += 0.01) pts.push(+r.toFixed(4));
    for (var r2 = 1.1; r2 <= 5.001; r2 += 0.1) pts.push(+r2.toFixed(4));
    pts.push(10, 20);
    var prevR = pts[0], prevF = f(prevR);
    if (Math.abs(prevF) < 1e-12) return prevR;
    for (var i = 1; i < pts.length; i++) {
      var curR = pts[i], curF = f(curR);
      if (!isNum(curF)) { prevR = curR; prevF = curF; continue; }
      if (Math.abs(curF) < 1e-12) return curR;
      if (isNum(prevF) && prevF * curF < 0) {
        var a = prevR, b = curR, fa = prevF;
        for (var it = 0; it < 100; it++) {
          var mid = (a + b) / 2, fm = f(mid);
          if (Math.abs(fm) < 1e-12 || (b - a) < 1e-12) return mid;
          if (fa * fm <= 0) { b = mid; } else { a = mid; fa = fm; }
        }
        return (a + b) / 2;
      }
      prevR = curR; prevF = curF;
    }
    return null;
  }

  // 回收期：rate=0 静态；rate>0 动态（折现现金流）；未回收返回 null
  function payback(cfs, rate) {
    var T = cfs.length - 1;
    var cum = 0;
    for (var t = 0; t <= T; t++) {
      var cf = rate ? cfs[t] / Math.pow(1 + rate, t) : cfs[t];
      var prev = cum;
      cum += cf;
      if (cum >= -1e-9) {
        if (t === 0) return 0;
        if (cf <= 0) continue;
        return (t - 1) + Math.abs(prev) / cf;
      }
    }
    return null;
  }

  /* ---------------- 输入校验 ---------------- */

  function validate(inp) {
    var errs = [];
    function add(path, msg) { errs.push({ path: path, message: msg }); }
    function num(v, path, label, opt) {
      opt = opt || {};
      if (!isNum(v)) { add(path, label + ' 须为数字'); return false; }
      if (opt.integer && Math.abs(v - Math.round(v)) > 1e-9) { add(path, label + ' 须为整数'); return false; }
      if (opt.min !== undefined && v < opt.min) { add(path, label + ' 不能小于 ' + opt.min); return false; }
      if (opt.max !== undefined && v > opt.max) { add(path, label + ' 不能大于 ' + opt.max); return false; }
      if (opt.exclusiveMin !== undefined && v <= opt.exclusiveMin) { add(path, label + ' 须大于 ' + opt.exclusiveMin); return false; }
      return true;
    }

    if (!inp || typeof inp !== 'object') { add('', '缺少输入数据'); return errs; }
    var b = inp.base || {}, inv = inp.investment || {}, fd = inp.funding || {}, ln = inp.loan || {};
    var wd = inp.wcDays || {}, dp = inp.dep || {}, cs = inp.cost || {}, ds = inp.distribution || {};

    num(b.buildYears, 'base.buildYears', '建设期', { integer: true, min: 1, max: 10 });
    num(b.operateYears, 'base.operateYears', '运营期', { integer: true, min: 1, max: 30 });
    var m = b.buildYears | 0, n = b.operateYears | 0;

    num(b.benchmarkRate, 'base.benchmarkRate', '基准收益率', { min: 0, max: 1 });
    num(b.benchmarkPt, 'base.benchmarkPt', '基准静态回收期', { exclusiveMin: 0 });
    num(b.benchmarkPD, 'base.benchmarkPD', '基准动态回收期', { exclusiveMin: 0 });
    num(b.longLoanRate, 'base.longLoanRate', '固定资产借款利率', { min: 0, max: 1 });
    num(b.workingLoanRate, 'base.workingLoanRate', '流动资金借款利率', { min: 0, max: 1 });
    num(b.incomeTaxRate, 'base.incomeTaxRate', '所得税率', { min: 0, max: 1 });
    num(b.vatRate, 'base.vatRate', '增值税率', { min: 0, max: 1 });
    num(b.urbanTaxRate, 'base.urbanTaxRate', '城市维护建设税率', { min: 0, max: 1 });
    num(b.eduTaxRate, 'base.eduTaxRate', '教育费附加税率', { min: 0, max: 1 });
    num(b.annualOutput, 'base.annualOutput', '年设计产量', { exclusiveMin: 0 });
    num(b.unitPrice, 'base.unitPrice', '产品单价', { min: 0 });

    if (!Array.isArray(b.loads) || (m >= 1 && n >= 1 && b.loads.length !== n)) {
      add('base.loads', '生产负荷需按运营期逐年填写');
    } else {
      for (var k = 0; k < n; k++) num(b.loads[k], 'base.loads.' + k, '第 ' + (k + 1) + ' 个运营年生产负荷', { min: 0, max: 2 });
    }

    if (!Array.isArray(inv.items) || inv.items.length === 0) {
      add('investment.items', '缺少工程费用明细');
    } else {
      inv.items.forEach(function (it, idx) {
        num(it.quantity, 'investment.items.' + idx + '.quantity', '工程量（' + (it.name || idx + 1) + '）', { min: 0 });
        num(it.unitPrice, 'investment.items.' + idx + '.unitPrice', '单价（' + (it.name || idx + 1) + '）', { min: 0 });
        num(it.equipment, 'investment.items.' + idx + '.equipment', '设备购置费（' + (it.name || idx + 1) + '）', { min: 0 });
      });
    }
    num(inv.installRate, 'investment.installRate', '安装费率', { min: 0, max: 1 });
    num(inv.basicReserveRate, 'investment.basicReserveRate', '基本预备费率', { min: 0, max: 1 });
    num(inv.priceReserveRate, 'investment.priceReserveRate', '涨价预备费率', { min: 0, max: 1 });
    num(inv.land, 'investment.land', '土地征用费', { min: 0 });
    num(inv.startup, 'investment.startup', '开办费', { min: 0 });
    num(inv.patent, 'investment.patent', '专利技术使用费', { min: 0 });

    if (!Array.isArray(fd.investmentShare) || (m >= 1 && fd.investmentShare.length !== m)) {
      add('funding.investmentShare', '建设投资年度分配比例须按建设期逐年填写');
    } else {
      var shareSum = 0;
      fd.investmentShare.forEach(function (v, j) {
        num(v, 'funding.investmentShare.' + j, '第 ' + (j + 1) + ' 年建设投资占比', { min: 0, max: 1 });
        if (isNum(v)) shareSum += v;
      });
      if (isNum(shareSum) && Math.abs(shareSum - 1) > 1e-6) add('funding.investmentShare', '建设投资年度分配比例之和须为 100%（当前 ' + Math.round(shareSum * 10000) / 100 + '%）');
    }
    if (!Array.isArray(fd.loanShare) || (m >= 1 && fd.loanShare.length !== m)) {
      add('funding.loanShare', '建设期分年借款比例须按建设期逐年填写');
    } else {
      fd.loanShare.forEach(function (v, j) {
        num(v, 'funding.loanShare.' + j, '第 ' + (j + 1) + ' 年借款比例', { min: 0, max: 1 });
      });
    }
    num(fd.workingLoanRatio, 'funding.workingLoanRatio', '流动资金借款比例', { min: 0, max: 1 });

    if (ln.method !== 'equalPrincipal' && ln.method !== 'equalPayment') add('loan.method', '还款方式无效');
    num(ln.repayStartOpYear, 'loan.repayStartOpYear', '还款起始年', { integer: true, min: 1, max: n });
    if (isNum(ln.repayStartOpYear)) {
      var maxR = n - Math.round(ln.repayStartOpYear) + 1;
      num(ln.repayYears, 'loan.repayYears', '还款年限', { integer: true, min: 1 });
      if (isNum(ln.repayYears) && ln.repayYears > maxR) add('loan.repayYears', '还款年限不能超过还款起始年之后的运营年数（最多 ' + maxR + ' 年）');
    } else {
      num(ln.repayYears, 'loan.repayYears', '还款年限', { integer: true, min: 1 });
    }

    ['receivable', 'raw', 'fuel', 'wip', 'finished', 'cash', 'payable'].forEach(function (key) {
      num(wd[key], 'wcDays.' + key, '最低周转天数', { exclusiveMin: 0 });
    });

    if (!dp || !Array.isArray(dp.cats) || dp.cats.length !== 3) {
      add('dep.cats', '折旧资产类别缺失');
    } else {
      dp.cats.forEach(function (c, idx) {
        num(c.life, 'dep.cats.' + idx + '.life', '折旧年限', { integer: true, min: 1, max: 100 });
        num(c.residualRate, 'dep.cats.' + idx + '.residualRate', '残值率', { min: 0, max: 0.9999 });
        if (['straight', 'doubleDeclining', 'sumDigits'].indexOf(c.method) < 0) add('dep.cats.' + idx + '.method', '折旧方法无效');
      });
    }
    num(dp.intangibleLife, 'dep.intangibleLife', '无形资产摊销年限', { integer: true, min: 1, max: 100 });
    num(dp.otherLife, 'dep.otherLife', '其他资产摊销年限', { integer: true, min: 1, max: 100 });

    num(cs.unitMaterial, 'cost.unitMaterial', '单位产品原材料成本', { min: 0 });
    num(cs.unitFuel, 'cost.unitFuel', '单位产品燃料动力成本', { min: 0 });
    num(cs.headcount, 'cost.headcount', '员工人数', { min: 0 });
    num(cs.wage, 'cost.wage', '人均年工资福利', { min: 0 });
    num(cs.repairRate, 'cost.repairRate', '修理费率', { min: 0, max: 1 });
    num(cs.otherRate, 'cost.otherRate', '其他费用综合费率', { min: 0, max: 1 });

    num(ds.reserveRate, 'distribution.reserveRate', '盈余公积金比例', { min: 0, max: 1 });
    num(ds.publicRate, 'distribution.publicRate', '盈余公益金比例', { min: 0, max: 1 });

    return errs;
  }

  /* ---------------- 折旧方法 ---------------- */

  function depreciationSchedule(original, life, resRate, method, n) {
    var dep = zeros(n), net = zeros(n);
    var residual = original * resRate;
    var book = original;
    var k, d;
    var useMethod = method;
    if (useMethod === 'doubleDeclining' && life <= 2) useMethod = 'straight';
    if (useMethod === 'sumDigits' && life <= 1) useMethod = 'straight';

    if (useMethod === 'doubleDeclining') {
      for (k = 1; k <= n; k++) {
        d = 0;
        if (k <= life) {
          if (k <= life - 2) {
            d = book * 2 / life;
            if (book - d < residual) d = Math.max(0, book - residual);
          } else {
            d = (book - residual) / (life - k + 1);
          }
          if (d < 0) d = 0;
        }
        book = book - d;
        if (book < residual) { d -= (residual - book) * 0; book = Math.max(book, residual); }
        dep[k] = d; net[k] = book;
      }
    } else if (useMethod === 'sumDigits') {
      var sumY = life * (life + 1) / 2;
      for (k = 1; k <= n; k++) {
        d = k <= life ? (original - residual) * (life - k + 1) / sumY : 0;
        book -= d; dep[k] = d; net[k] = book;
      }
    } else {
      var straight = (original - residual) / life;
      for (k = 1; k <= n; k++) {
        d = k <= life ? straight : 0;
        book -= d; dep[k] = d; net[k] = book;
      }
    }
    return { dep: dep, net: net };
  }

  function amortSchedule(original, life, n) {
    var am = zeros(n), net = zeros(n);
    var d = original / life, book = original;
    for (var k = 1; k <= n; k++) {
      var v = k <= life ? d : 0;
      book -= v; am[k] = v; net[k] = book;
    }
    return { amort: am, net: net };
  }

  /* ---------------- 主计算 ---------------- */

  function compute(inputs) {
    var errors = validate(inputs);
    if (errors.length) return { errors: errors };

    var b = inputs.base, invIn = inputs.investment, fd = inputs.funding, ln = inputs.loan;
    var wd = inputs.wcDays, dp = inputs.dep, cs = inputs.cost, ds = inputs.distribution;
    var m = Math.round(b.buildYears), n = Math.round(b.operateYears), T = m + n;
    var k, i, t;

    /* ---- 1. 建设投资（附表1） ---- */
    var invItems = invIn.items.map(function (it) {
      var build = it.quantity * it.unitPrice;
      var equip = it.equipment;
      var install = equip * invIn.installRate;
      return { name: it.name, build: build, equip: equip, install: install, total: build + equip + install };
    });
    var buildTotal = invItems.reduce(function (s, it) { return s + it.build; }, 0);
    var equipTotal = invItems.reduce(function (s, it) { return s + it.equip; }, 0);
    var installTotal = invItems.reduce(function (s, it) { return s + it.install; }, 0);
    var engineering = buildTotal + equipTotal + installTotal;
    var other = { land: invIn.land, startup: invIn.startup, patent: invIn.patent, total: invIn.land + invIn.startup + invIn.patent };
    var basicReserve = (engineering + other.total) * invIn.basicReserveRate;
    var priceReserve = engineering * invIn.priceReserveRate;
    var reserves = basicReserve + priceReserve;
    var constructionInvestment = engineering + other.total + reserves;

    /* ---- 2. 分年投资 / 资金筹措 / 建设期利息（附表4 前半） ---- */
    var invByYear = zeros(T), loanByYear = zeros(T), equityByYear = zeros(T), interestByYear = zeros(T);
    var cumDebt = 0;
    for (var j = 1; j <= m; j++) {
      var invJ = constructionInvestment * fd.investmentShare[j - 1];
      var loanJ = invJ * fd.loanShare[j - 1];
      var intJ = (cumDebt + loanJ) * b.longLoanRate; // 模板口径：当年借款全年计息
      invByYear[j] = invJ;
      loanByYear[j] = loanJ;
      equityByYear[j] = invJ - loanJ;
      interestByYear[j] = intJ;
      cumDebt += loanJ + intJ;
    }
    var constructionInterest = sumI(interestByYear);

    /* ---- 3. 折旧（附表5） ---- */
    var depBases = [
      buildTotal + reserves + constructionInterest,  // 房屋及建筑物（含预备费、建设期利息）
      equipTotal + installTotal,                      // 设备及安装
      other.land                                      // 土地征用费
    ];
    var depNames = ['房屋及建筑物', '设备及安装', '土地征用费'];
    var depCats = dp.cats.map(function (c, idx) {
      var sch = depreciationSchedule(depBases[idx], Math.round(c.life), c.residualRate, c.method, n);
      return {
        name: depNames[idx], original: depBases[idx], life: Math.round(c.life),
        residualRate: c.residualRate, method: c.method, dep: sch.dep, net: sch.net
      };
    });
    var depByYear = zeros(n), depNetByYear = zeros(n);
    for (k = 1; k <= n; k++) {
      for (var c1 = 0; c1 < depCats.length; c1++) {
        depByYear[k] += depCats[c1].dep[k];
        depNetByYear[k] += depCats[c1].net[k];
      }
    }
    var depTotalOriginal = depCats.reduce(function (s, c) { return s + c.original; }, 0);

    /* ---- 4. 摊销（附表6） ---- */
    var intangibleSch = amortSchedule(other.patent, Math.round(dp.intangibleLife), n);
    var otherAssetSch = amortSchedule(other.startup, Math.round(dp.otherLife), n);
    var amortByYear = zeros(n), amortNetByYear = zeros(n);
    for (k = 1; k <= n; k++) {
      amortByYear[k] = intangibleSch.amort[k] + otherAssetSch.amort[k];
      amortNetByYear[k] = intangibleSch.net[k] + otherAssetSch.net[k];
    }
    var amortTotalOriginal = other.patent + other.startup;

    /* ---- 5. 成本（不含利息部分）与经营成本（附表7 先行） ---- */
    var material = zeros(n), fuel = zeros(n), wage = zeros(n), repair = zeros(n), otherCost = zeros(n), operatingCost = zeros(n);
    for (k = 1; k <= n; k++) {
      var load = b.loads[k - 1];
      material[k] = b.annualOutput * cs.unitMaterial * load;
      fuel[k] = b.annualOutput * cs.unitFuel * load;
      wage[k] = cs.headcount * cs.wage * load;
      repair[k] = depByYear[k] * cs.repairRate;
      otherCost[k] = (material[k] + fuel[k] + wage[k]) * cs.otherRate;
      operatingCost[k] = material[k] + fuel[k] + wage[k] + repair[k] + otherCost[k];
    }

    /* ---- 6. 流动资金（附表2） ---- */
    var wc = {
      receivable: zeros(n), raw: zeros(n), fuelInv: zeros(n), wip: zeros(n), finished: zeros(n),
      inventory: zeros(n), cash: zeros(n), currentAssets: zeros(n),
      payable: zeros(n), currentLiab: zeros(n), wc: zeros(n), wcIncrease: zeros(n),
      wcLoanIncrease: zeros(n), wcLoanBalance: zeros(n), wcInterest: zeros(n)
    };
    var tRec = 360 / wd.receivable, tRaw = 360 / wd.raw, tFuel = 360 / wd.fuel, tWip = 360 / wd.wip;
    var tFin = 360 / wd.finished, tCash = 360 / wd.cash, tPay = 360 / wd.payable;
    for (k = 1; k <= n; k++) {
      wc.receivable[k] = operatingCost[k] / tRec;
      wc.raw[k] = material[k] / tRaw;
      wc.fuelInv[k] = fuel[k] / tFuel;
      wc.wip[k] = (material[k] + fuel[k] + wage[k] + repair[k] + otherCost[k]) / tWip;
      wc.finished[k] = operatingCost[k] / tFin;
      wc.cash[k] = (wage[k] + otherCost[k]) / tCash;
      wc.inventory[k] = wc.raw[k] + wc.fuelInv[k] + wc.wip[k] + wc.finished[k];
      wc.currentAssets[k] = wc.receivable[k] + wc.inventory[k] + wc.cash[k];
      wc.payable[k] = (material[k] + fuel[k]) / tPay;
      wc.currentLiab[k] = wc.payable[k];
      wc.wc[k] = wc.currentAssets[k] - wc.currentLiab[k];
      wc.wcIncrease[k] = wc.wc[k] - (k > 1 ? wc.wc[k - 1] : 0);
      wc.wcLoanIncrease[k] = wc.wcIncrease[k] * fd.workingLoanRatio;
      wc.wcLoanBalance[k] = wc.wc[k] * fd.workingLoanRatio;
      wc.wcInterest[k] = wc.wcLoanBalance[k] * b.workingLoanRate;
    }

    /* ---- 7. 长期借款还本付息（附表3） ---- */
    var lBegin = zeros(T), lDraw = zeros(T), lInterest = zeros(T), lPaid = zeros(T), lRepay = zeros(T), lBalance = zeros(T);
    var startCal = m + Math.round(ln.repayStartOpYear);
    var R = Math.round(ln.repayYears);
    var endCal = Math.min(T, startCal + R - 1);
    {
      var P0 = 0;
      for (i = 1; i <= m; i++) {
        lBegin[i] = i > 1 ? lBalance[i - 1] : 0;
        lDraw[i] = loanByYear[i];
        lInterest[i] = interestByYear[i];
        lPaid[i] = 0;
        lRepay[i] = 0;
        lBalance[i] = lBegin[i] + lDraw[i] + lInterest[i];
      }
      P0 = lBalance[startCal - 1] || 0;
      var annualPay = 0;
      if (P0 > 0) {
        if (ln.method === 'equalPayment') {
          if (b.longLoanRate === 0) annualPay = P0 / R;
          else {
            var rr = Math.pow(1 + b.longLoanRate, R);
            annualPay = P0 * b.longLoanRate * rr / (rr - 1);
          }
        }
      }
      for (i = m + 1; i <= T; i++) {
        lBegin[i] = lBalance[i - 1];
        lDraw[i] = 0;
        lInterest[i] = lBegin[i] * b.longLoanRate;
        lPaid[i] = lInterest[i];
        var repay = 0;
        if (i >= startCal && i <= endCal && lBegin[i] > EPS) {
          if (ln.method === 'equalPrincipal') {
            repay = P0 / R;
          } else {
            repay = annualPay - lInterest[i];
          }
          if (i === endCal || repay > lBegin[i]) repay = lBegin[i];
          if (repay < 0) repay = 0;
        }
        lRepay[i] = repay;
        lBalance[i] = lBegin[i] - repay;
      }
    }
    var loanTotalBorrow = sumI(lDraw);
    var loanTotalInterest = sumI(lInterest);
    var repayPeriod = 0;
    for (i = 1; i <= T; i++) if (lRepay[i] > EPS) repayPeriod++;
    // 上面统计的是发生还本的年份数
    var firstRepayCal = null, lastRepayCal = null;
    for (i = 1; i <= T; i++) {
      if (lRepay[i] > EPS) {
        if (firstRepayCal === null) firstRepayCal = i;
        lastRepayCal = i;
      }
    }

    /* ---- 8. 总成本 / 损益（附表7 / 附表9） ---- */
    var interestExpense = zeros(n);
    var totalCost = zeros(n), fixedCost = zeros(n), variableCost = zeros(n), bep = zeros(n);
    var revenue = zeros(n), vat = zeros(n), urban = zeros(n), edu = zeros(n), taxSurcharge = zeros(n);
    var profit = zeros(n), incomeTax = zeros(n), afterTax = zeros(n);
    var reserve = zeros(n), publicFund = zeros(n), undistributed = zeros(n), cumUndistributed = zeros(n);
    var losses = []; // { year, remaining }，税法口径：亏损结转最长 5 年
    for (k = 1; k <= n; k++) {
      i = m + k;
      interestExpense[k] = lPaid[i] + wc.wcInterest[k];
      totalCost[k] = material[k] + fuel[k] + wage[k] + repair[k] + depByYear[k] + amortByYear[k] + interestExpense[k] + otherCost[k];
      fixedCost[k] = repair[k] + depByYear[k] + amortByYear[k] + interestExpense[k]; // 模板口径
      variableCost[k] = totalCost[k] - fixedCost[k];

      revenue[k] = b.annualOutput * b.unitPrice * b.loads[k - 1];
      vat[k] = (revenue[k] - material[k] - fuel[k]) * b.vatRate / (1 + b.vatRate);
      urban[k] = vat[k] * b.urbanTaxRate;
      edu[k] = vat[k] * b.eduTaxRate;
      taxSurcharge[k] = vat[k] + urban[k] + edu[k];
      var denom = revenue[k] - taxSurcharge[k] - variableCost[k];
      bep[k] = denom > EPS ? fixedCost[k] / denom : null;

      profit[k] = revenue[k] - taxSurcharge[k] - totalCost[k];

      // 所得税（亏损结转 5 年）
      for (var li = losses.length - 1; li >= 0; li--) {
        if (k - losses[li].year > 5) losses.splice(li, 1);
      }
      var taxable = profit[k];
      if (taxable > 0) {
        for (var lj = 0; lj < losses.length && taxable > 0; lj++) {
          var use = Math.min(losses[lj].remaining, taxable);
          losses[lj].remaining -= use;
          taxable -= use;
        }
        for (var lk2 = losses.length - 1; lk2 >= 0; lk2--) {
          if (losses[lk2].remaining <= 1e-12) losses.splice(lk2, 1);
        }
        incomeTax[k] = taxable > 0 ? taxable * b.incomeTaxRate : 0;
      } else {
        incomeTax[k] = 0;
        if (taxable < -1e-12) losses.push({ year: k, remaining: -taxable });
      }

      afterTax[k] = profit[k] - incomeTax[k];
      reserve[k] = Math.max(0, afterTax[k]) * ds.reserveRate;
      publicFund[k] = Math.max(0, afterTax[k]) * ds.publicRate;
      undistributed[k] = afterTax[k] - reserve[k] - publicFund[k];
      cumUndistributed[k] = cumUndistributed[k - 1] + undistributed[k];
    }

    /* ---- 9. 资金筹措/运用汇总（附表4 后半） ---- */
    var f4 = {
      total: zeros(T), totalInv: zeros(T), totalInt: zeros(T), totalWc: zeros(T),
      cap: zeros(T), capInv: zeros(T), capWc: zeros(T),
      debt: zeros(T), debtInv: zeros(T), debtInt: zeros(T), debtWc: zeros(T)
    };
    for (i = 1; i <= T; i++) {
      if (i <= m) {
        f4.totalInv[i] = invByYear[i];
        f4.totalInt[i] = interestByYear[i];
        f4.capInv[i] = equityByYear[i];
        f4.debtInv[i] = loanByYear[i];
        f4.debtInt[i] = interestByYear[i];
      } else {
        k = i - m;
        f4.totalWc[i] = wc.wcIncrease[k];
        f4.capWc[i] = wc.wcIncrease[k] - wc.wcLoanIncrease[k];
        f4.debtWc[i] = wc.wcLoanIncrease[k];
      }
      f4.total[i] = f4.totalInv[i] + f4.totalInt[i] + f4.totalWc[i];
      f4.cap[i] = f4.capInv[i] + f4.capWc[i];
      f4.debt[i] = f4.debtInv[i] + f4.debtInt[i] + f4.debtWc[i];
    }

    /* ---- 10. 资金来源与运用（附表10） ---- */
    var src = {
      profit: zeros(T), dep: zeros(T), amort: zeros(T), fixedLoan: zeros(T),
      wcLoan: zeros(T), own: zeros(T), salvage: zeros(T), wcRecover: zeros(T), total: zeros(T)
    };
    var use = { inv: zeros(T), interest: zeros(T), wcInc: zeros(T), incomeTax: zeros(T), repay: zeros(T), total: zeros(T) };
    var surplus = zeros(T), cumSurplus = zeros(T);
    for (i = 1; i <= T; i++) {
      if (i <= m) {
        src.fixedLoan[i] = loanByYear[i] + interestByYear[i];
        src.own[i] = equityByYear[i];
        use.inv[i] = invByYear[i];
        use.interest[i] = interestByYear[i];
      } else {
        k = i - m;
        src.profit[i] = profit[k];
        src.dep[i] = depByYear[k];
        src.amort[i] = amortByYear[k];
        src.wcLoan[i] = wc.wcLoanIncrease[k];
        src.own[i] = wc.wcIncrease[k] - wc.wcLoanIncrease[k];
        use.wcInc[i] = wc.wcIncrease[k];
        use.incomeTax[i] = incomeTax[k];
        use.repay[i] = lRepay[i];
      }
      src.total[i] = src.profit[i] + src.dep[i] + src.amort[i] + src.fixedLoan[i] + src.wcLoan[i] + src.own[i] + src.salvage[i] + src.wcRecover[i];
      use.total[i] = use.inv[i] + use.interest[i] + use.wcInc[i] + use.incomeTax[i] + use.repay[i];
      surplus[i] = src.total[i] - use.total[i];
    }
    src.salvage[T] = depNetByYear[n];
    src.wcRecover[T] = wc.wc[n];
    for (i = 1; i <= T; i++) {
      if (i === T) {
        src.total[i] = src.profit[i] + src.dep[i] + src.amort[i] + src.fixedLoan[i] + src.wcLoan[i] + src.own[i] + src.salvage[i] + src.wcRecover[i];
        surplus[i] = src.total[i] - use.total[i];
      }
      cumSurplus[i] = cumSurplus[i - 1] + surplus[i];
    }

    /* ---- 11. 现金流量表（11-1 / 11-2，t = 0..T） ---- */
    function buildCF(equityView) {
      var N = T + 1;
      var inflow = { revenue: zeros(T), salvage: zeros(T), wcRecover: zeros(T), total: zeros(T) };
      var outflow = equityView
        ? { capital: zeros(T), repay: zeros(T), interest: zeros(T), opCost: zeros(T), tax: zeros(T), incomeTax: zeros(T), total: zeros(T) }
        : { inv: zeros(T), wc: zeros(T), opCost: zeros(T), tax: zeros(T), incomeTax: zeros(T), total: zeros(T) };
      var net = zeros(T), cum = zeros(T), preNet = zeros(T), preCum = zeros(T);
      for (t = 0; t <= T; t++) {
        // 流入（经营类在 t = m+k；回收在 t = T）
        if (t >= m + 1) inflow.revenue[t] = revenue[t - m];
        if (t === T) { inflow.salvage[t] = depNetByYear[n]; inflow.wcRecover[t] = wc.wc[n]; }
        inflow.total[t] = inflow.revenue[t] + inflow.salvage[t] + inflow.wcRecover[t];

        // 流出（投资类提前一年：日历年 i 的投入放 t = i−1）
        if (equityView) {
          if (t <= m - 1) outflow.capital[t] = equityByYear[t + 1];
          if (t >= m && t <= T - 1) outflow.capital[t] = wc.wcIncrease[t - m + 1] - wc.wcLoanIncrease[t - m + 1];
          if (t >= m + 1) {
            outflow.repay[t] = lRepay[t];
            outflow.interest[t] = interestExpense[t - m];
            outflow.opCost[t] = operatingCost[t - m];
            outflow.tax[t] = taxSurcharge[t - m];
            outflow.incomeTax[t] = incomeTax[t - m];
          }
          outflow.total[t] = outflow.capital[t] + outflow.repay[t] + outflow.interest[t] + outflow.opCost[t] + outflow.tax[t] + outflow.incomeTax[t];
        } else {
          if (t <= m - 1) outflow.inv[t] = invByYear[t + 1];
          if (t >= m && t <= T - 1) outflow.wc[t] = wc.wcIncrease[t - m + 1];
          if (t >= m + 1) {
            outflow.opCost[t] = operatingCost[t - m];
            outflow.tax[t] = taxSurcharge[t - m];
            outflow.incomeTax[t] = incomeTax[t - m];
          }
          outflow.total[t] = outflow.inv[t] + outflow.wc[t] + outflow.opCost[t] + outflow.tax[t] + outflow.incomeTax[t];
        }
        net[t] = inflow.total[t] - outflow.total[t];
        cum[t] = (t > 0 ? cum[t - 1] : 0) + net[t];
        preNet[t] = net[t] + outflow.incomeTax[t];
        preCum[t] = (t > 0 ? preCum[t - 1] : 0) + preNet[t];
      }
      return { inflow: inflow, outflow: outflow, net: net, cum: cum, preNet: preNet, preCum: preCum };
    }
    var cfAll = buildCF(false), cfEquity = buildCF(true);

    /* ---- 12. 资产负债表（附表12，日历年 1..T） ---- */
    var bs = {
      receivable: zeros(T), inventory: zeros(T), cash: zeros(T), cumSurplusUsed: zeros(T), currentAssets: zeros(T),
      fixedNet: zeros(T), intangibleNet: zeros(T), cip: zeros(T), totalAssets: zeros(T),
      payable: zeros(T), wcLoan: zeros(T), currentLiab: zeros(T), longLoan: zeros(T),
      capital: zeros(T), cumReserve: zeros(T), cumPublic: zeros(T), cumUndist: zeros(T), equity: zeros(T),
      totalLE: zeros(T), diff: zeros(T), debtRatio: zeros(T), currentRatio: zeros(T), quickRatio: zeros(T)
    };
    for (i = 1; i <= T; i++) {
      if (i <= m) {
        bs.cip[i] = bs.cip[i - 1] + invByYear[i] + interestByYear[i];
        bs.totalAssets[i] = bs.cip[i];
        bs.longLoan[i] = lBalance[i];
        bs.capital[i] = bs.capital[i - 1] + equityByYear[i];
        bs.equity[i] = bs.capital[i];
        bs.totalLE[i] = bs.longLoan[i] + bs.equity[i];
      } else {
        k = i - m;
        bs.receivable[i] = wc.receivable[k];
        bs.inventory[i] = wc.inventory[k];
        bs.cash[i] = wc.cash[k];
        // 累计盈余资金：末年扣除回收项（回收余值、回收流动资金），避免与资产端重复计入
        bs.cumSurplusUsed[i] = cumSurplus[i] - (i === T ? (depNetByYear[n] + wc.wc[n]) : 0);
        bs.currentAssets[i] = bs.receivable[i] + bs.inventory[i] + bs.cash[i] + bs.cumSurplusUsed[i];
        bs.fixedNet[i] = depNetByYear[k];
        bs.intangibleNet[i] = amortNetByYear[k];
        bs.totalAssets[i] = bs.currentAssets[i] + bs.fixedNet[i] + bs.intangibleNet[i];
        bs.payable[i] = wc.payable[k];
        bs.wcLoan[i] = wc.wcLoanBalance[k];
        bs.currentLiab[i] = bs.payable[i] + bs.wcLoan[i];
        bs.longLoan[i] = lBalance[i];
        bs.capital[i] = bs.capital[i - 1] + (wc.wcIncrease[k] - wc.wcLoanIncrease[k]);
        bs.cumReserve[i] = bs.cumReserve[i - 1] + reserve[k];
        bs.cumPublic[i] = bs.cumPublic[i - 1] + publicFund[k];
        bs.cumUndist[i] = cumUndistributed[k];
        bs.equity[i] = bs.capital[i] + bs.cumReserve[i] + bs.cumPublic[i] + bs.cumUndist[i];
        bs.totalLE[i] = bs.currentLiab[i] + bs.longLoan[i] + bs.equity[i];
        bs.debtRatio[i] = bs.totalAssets[i] > EPS ? (bs.currentLiab[i] + bs.longLoan[i]) / bs.totalAssets[i] : null;
        bs.currentRatio[i] = bs.currentLiab[i] > EPS ? bs.currentAssets[i] / bs.currentLiab[i] : null;
        bs.quickRatio[i] = bs.currentLiab[i] > EPS ? (bs.currentAssets[i] - bs.inventory[i]) / bs.currentLiab[i] : null;
      }
      bs.diff[i] = bs.totalAssets[i] - bs.totalLE[i];
    }

    /* ---- 13. 指标 ---- */
    function metrics(cf) {
      return {
        npv: npv(b.benchmarkRate, cf.net),
        irr: irr(cf.net),
        pt: payback(cf.net, 0),
        pd: payback(cf.net, b.benchmarkRate)
      };
    }
    function metricsPre(cf) {
      return {
        npv: npv(b.benchmarkRate, cf.preNet),
        irr: irr(cf.preNet),
        pt: payback(cf.preNet, 0),
        pd: payback(cf.preNet, b.benchmarkRate)
      };
    }
    var ind = {
      allPre: metricsPre(cfAll),
      allPost: metrics(cfAll),
      eqPre: metricsPre(cfEquity),
      eqPost: metrics(cfEquity)
    };

    var totalInvestment = constructionInvestment + constructionInterest + wc.wc[n];
    var totalEquity = sumI(equityByYear) + sumI(f4.capWc);
    var ebitArr = zeros(n);
    for (k = 1; k <= n; k++) ebitArr[k] = profit[k] + interestExpense[k];
    var ebitList = [], atList = [];
    for (k = 1; k <= n; k++) { ebitList.push(ebitArr[k]); atList.push(afterTax[k]); }
    ind.totalInvestment = totalInvestment;
    ind.totalEquity = totalEquity;
    ind.constructionInvestment = constructionInvestment;
    ind.constructionInterest = constructionInterest;
    ind.wcFinal = wc.wc[n];
    ind.roi = totalInvestment > EPS ? mean(ebitList) / totalInvestment : null;
    ind.roe = totalEquity > EPS ? mean(atList) / totalEquity : null;
    ind.bepNormal = bep[n];
    ind.icr = zeros(n); ind.dscr = zeros(n);
    for (k = 1; k <= n; k++) {
      ind.icr[k] = interestExpense[k] > EPS ? ebitArr[k] / interestExpense[k] : null;
      var dscrDen = lRepay[m + k] + interestExpense[k];
      ind.dscr[k] = dscrDen > EPS ? (afterTax[k] + depByYear[k] + amortByYear[k] + interestExpense[k]) / dscrDen : null;
    }
    ind.icrNormal = ind.icr[n];
    ind.dscrNormal = ind.dscr[n];
    ind.repayPeriod = repayPeriod;
    ind.firstRepayCal = firstRepayCal;
    ind.lastRepayCal = lastRepayCal;
    ind.debtRatioNormal = bs.debtRatio[T];
    ind.currentRatioNormal = bs.currentRatio[T];
    ind.quickRatioNormal = bs.quickRatio[T];

    /* ---- 14. 汇总经济数据 ---- */
    var totals = {
      revenue: sumI(revenue), taxSurcharge: sumI(taxSurcharge), vat: sumI(vat), urban: sumI(urban), edu: sumI(edu),
      totalCost: sumI(totalCost), fixedCost: sumI(fixedCost), variableCost: sumI(variableCost), operatingCost: sumI(operatingCost),
      profit: sumI(profit), incomeTax: sumI(incomeTax), afterTax: sumI(afterTax),
      reserve: sumI(reserve), publicFund: sumI(publicFund),
      interestExpense: sumI(interestExpense), dep: sumI(depByYear), amort: sumI(amortByYear)
    };

    return {
      errors: [],
      T: T, m: m, n: n,
      inv: {
        items: invItems, buildTotal: buildTotal, equipTotal: equipTotal, installTotal: installTotal,
        engineering: engineering, other: other, basicReserve: basicReserve, priceReserve: priceReserve,
        reserves: reserves, total: constructionInvestment, shares: invItems.map(function (it) { return constructionInvestment > EPS ? it.total / constructionInvestment : 0; })
      },
      constructionInterest: constructionInterest,
      invByYear: invByYear, loanByYear: loanByYear, equityByYear: equityByYear, interestByYear: interestByYear,
      f4: f4,
      dep: { cats: depCats, byYear: depByYear, netByYear: depNetByYear, totalOriginal: depTotalOriginal },
      amort: {
        intangible: { original: other.patent, life: Math.round(dp.intangibleLife), amort: intangibleSch.amort, net: intangibleSch.net },
        otherAsset: { original: other.startup, life: Math.round(dp.otherLife), amort: otherAssetSch.amort, net: otherAssetSch.net },
        byYear: amortByYear, netByYear: amortNetByYear, totalOriginal: amortTotalOriginal
      },
      wc: wc,
      loan: {
        begin: lBegin, draw: lDraw, interest: lInterest, paid: lPaid, repay: lRepay, balance: lBalance,
        totalBorrow: loanTotalBorrow, totalInterest: loanTotalInterest,
        startCal: startCal, endCal: endCal, repayPeriod: repayPeriod
      },
      op: {
        load: b.loads.slice(0, n),
        material: material, fuel: fuel, wage: wage, repair: repair, otherCost: otherCost, operatingCost: operatingCost,
        interestExpense: interestExpense, totalCost: totalCost, fixedCost: fixedCost, variableCost: variableCost, bep: bep,
        revenue: revenue, vat: vat, urban: urban, edu: edu, taxSurcharge: taxSurcharge,
        profit: profit, incomeTax: incomeTax, afterTax: afterTax,
        reserve: reserve, publicFund: publicFund, undistributed: undistributed, cumUndistributed: cumUndistributed
      },
      fund: { src: src, use: use, surplus: surplus, cumSurplus: cumSurplus },
      cf: { all: cfAll, equity: cfEquity },
      bs: bs,
      ind: ind,
      totals: totals
    };
  }

  /* ---------------- 敏感性分析 ---------------- */

  function cloneInputs(inputs) { return JSON.parse(JSON.stringify(inputs)); }

  // factor: 'investment' | 'revenue' | 'cost'；d：变动幅度（如 0.1 = +10%）
  function perturb(inputs, factor, d) {
    var inp = cloneInputs(inputs);
    var k = 1 + d;
    if (factor === 'investment') {
      inp.investment.items.forEach(function (it) { it.quantity *= k; it.equipment *= k; });
      inp.investment.land *= k; inp.investment.startup *= k; inp.investment.patent *= k;
    } else if (factor === 'revenue') {
      inp.base.unitPrice *= k;
    } else if (factor === 'cost') {
      inp.cost.unitMaterial *= k; inp.cost.unitFuel *= k; inp.cost.wage *= k; inp.cost.repairRate *= k;
    }
    return inp;
  }

  var SENS_FACTORS = [
    { key: 'investment', name: '建设投资' },
    { key: 'revenue', name: '营业收入' },
    { key: 'cost', name: '经营成本' }
  ];
  var SENS_DS = [-0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2];

  // 返回 { base:{npv,irr}, factors:[{key,name,points:[{d,npv,irr}],beta,rank,critical}] }
  function analyzeSensitivity(inputs, baseOut) {
    var base = baseOut && !baseOut.errors ? baseOut : compute(inputs);
    if (base.errors && base.errors.length) return null;
    var baseNpv = base.ind.allPost.npv, baseIrr = base.ind.allPost.irr;
    var factors = SENS_FACTORS.map(function (f) {
      var points = SENS_DS.map(function (d) {
        if (d === 0) return { d: 0, npv: baseNpv, irr: baseIrr };
        var o = compute(perturb(inputs, f.key, d));
        if (o.errors && o.errors.length) return { d: d, npv: null, irr: null };
        return { d: d, npv: o.ind.allPost.npv, irr: o.ind.allPost.irr };
      });
      var p10 = null;
      for (var pi = 0; pi < points.length; pi++) if (points[pi].d === 0.1) p10 = points[pi];
      var beta = null;
      if (p10 && isNum(p10.npv) && Math.abs(baseNpv) > 1e-9) {
        beta = ((p10.npv - baseNpv) / Math.abs(baseNpv)) / 0.10;
      }
      // 临界点：NPV(d) = 0（在 [-0.9, +3.0] 内二分）
      var critical = null;
      function fval(d) {
        var o = compute(perturb(inputs, f.key, d));
        return (o.errors && o.errors.length) ? NaN : o.ind.allPost.npv;
      }
      var lo = -0.9, hi = 3.0;
      var flo = fval(lo), fhi = fval(hi);
      if (isNum(flo) && isNum(fhi) && flo * fhi < 0) {
        for (var it = 0; it < 80; it++) {
          var mid = (lo + hi) / 2, fm = fval(mid);
          if (!isNum(fm)) break;
          if (Math.abs(fm) < 1e-9) { lo = hi = mid; break; }
          if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
        }
        critical = (lo + hi) / 2;
      }
      return { key: f.key, name: f.name, points: points, beta: beta, critical: critical };
    });
    var sorted = factors.slice().sort(function (a, b2) {
      return Math.abs(b2.beta || 0) - Math.abs(a.beta || 0);
    });
    sorted.forEach(function (f, idx) { f.rank = idx + 1; });
    return { base: { npv: baseNpv, irr: baseIrr }, factors: factors };
  }

  return {
    compute: compute,
    validate: validate,
    perturb: perturb,
    analyzeSensitivity: analyzeSensitivity,
    npv: npv,
    irr: irr,
    payback: payback,
    SENS_FACTORS: SENS_FACTORS,
    SENS_DS: SENS_DS
  };
});
