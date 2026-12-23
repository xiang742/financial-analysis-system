/* 项目财务分析系统 · 示例参数（满版 20261124.xls 的输入数据） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FinPreset = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  return {
    meta: { name: '', industry: '', location: '' },
    base: {
      buildYears: 2,
      operateYears: 4,
      loads: [0.6, 0.8, 1, 1],
      benchmarkRate: 0.10,
      benchmarkPt: 5,
      benchmarkPD: 5.7,
      longLoanRate: 0.05,
      workingLoanRate: 0.04,
      incomeTaxRate: 0.25,
      vatRate: 0.17,
      urbanTaxRate: 0.04,
      eduTaxRate: 0.02,
      annualOutput: 100,
      unitPrice: 140
    },
    investment: {
      items: [
        { name: '主要项目', quantity: 100, unitPrice: 10, equipment: 200 },
        { name: '辅助项目', quantity: 100, unitPrice: 10, equipment: 200 },
        { name: '公共工程', quantity: 0, unitPrice: 0, equipment: 0 },
        { name: '环境工程', quantity: 0, unitPrice: 0, equipment: 0 }
      ],
      installRate: 0.10,
      basicReserveRate: 0.10,
      priceReserveRate: 0.10,
      land: 2000,
      startup: 800,
      patent: 0
    },
    funding: {
      investmentShare: [0.5, 0.5],
      loanShare: [0.4, 0.4],
      workingLoanRatio: 0.70
    },
    loan: {
      method: 'equalPrincipal',
      repayStartOpYear: 1,
      repayYears: 4
    },
    wcDays: {
      receivable: 60,
      raw: 30,
      fuel: 30,
      wip: 20,
      finished: 30,
      cash: 30,
      payable: 60
    },
    dep: {
      cats: [
        { life: 10, residualRate: 0.10, method: 'straight' },
        { life: 10, residualRate: 0.10, method: 'straight' },
        { life: 10, residualRate: 0.0, method: 'straight' }
      ],
      intangibleLife: 4,
      otherLife: 4
    },
    cost: {
      unitMaterial: 60,
      unitFuel: 3,
      headcount: 100,
      wage: 10,
      repairRate: 0.20,
      otherRate: 0.05
    },
    distribution: {
      reserveRate: 0.10,
      publicRate: 0.10
    }
  };
});
