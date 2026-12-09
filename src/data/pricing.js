(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MartiPricing = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PRICING = {
    MIN_ORDER_TOTAL: 15300,
    CLASSIC: {
      BASE_RATE: 1400,
      RATE_AT_50K: 1100,
      MIN_RATE: 900,
      FULL_PRICE_BELOW: 50000,
      MAX_DISCOUNT_FROM: 60000
    },
    MATERIALS: [
      {
        id: 'msd-classic',
        name: 'MSD Classic',
        type: 'ПВХ',
        kind: 'pvc',
        surfaces: ['Матовый', 'Сатиновый', 'Глянцевый'],
        rate: 1400,
        discount: true,
        manufacturer: 'MSD',
        country: 'Китай',
        warranty: '7 лет'
      },
      {
        id: 'premium',
        name: 'Premium',
        type: 'ПВХ',
        kind: 'pvc',
        surfaces: ['Матовый', 'Сатиновый', 'Глянцевый'],
        rate: 1600,
        discount: true,
        manufacturer: 'MSD',
        country: 'Китай',
        warranty: '10 лет'
      },
      {
        id: 'descor',
        name: 'Descor',
        type: 'Тканевый',
        kind: 'tissue',
        surfaces: [],
        rate: 1900,
        discount: true,
        manufacturer: 'PONGS',
        country: 'Германия',
        warranty: '10 лет'
      },
      {
        id: 'clipso',
        name: 'Clipso',
        type: 'Тканевый',
        kind: 'tissue',
        surfaces: [],
        rate: 2900,
        discount: true,
        manufacturer: 'CLIPSO',
        country: 'Франция',
        warranty: '10 лет'
      }
    ]
  };

  var byId = {};
  PRICING.MATERIALS.forEach(function (material) {
    byId[material.id] = material;
  });

  function getMaterial(id) {
    return byId[id] || null;
  }

  function getMaterials() {
    return PRICING.MATERIALS.slice();
  }

  function toNonNegativeNumber(value) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) return 0;
    return number;
  }

  function getClassicRate(preDiscountSum) {
    var pre = toNonNegativeNumber(preDiscountSum);
    var classic = PRICING.CLASSIC;

    if (pre < classic.FULL_PRICE_BELOW) return classic.BASE_RATE;
    if (pre >= classic.MAX_DISCOUNT_FROM) return classic.MIN_RATE;

    var progress = (pre - classic.FULL_PRICE_BELOW) /
      (classic.MAX_DISCOUNT_FROM - classic.FULL_PRICE_BELOW);

    return classic.RATE_AT_50K - progress * (classic.RATE_AT_50K - classic.MIN_RATE);
  }

  function getRateCoefficient(preDiscountSum) {
    return getClassicRate(preDiscountSum) / PRICING.CLASSIC.BASE_RATE;
  }

  function getSurfaces(material) {
    return material && Array.isArray(material.surfaces) ? material.surfaces.slice() : [];
  }

  function getEffectiveRate(material, preDiscountSum) {
    if (!material || typeof material.rate !== 'number') {
      throw new Error('Unknown material');
    }

    if (!material.discount) return material.rate;

    return material.rate * getRateCoefficient(preDiscountSum);
  }

  function calculateCeiling(material, area) {
    if (!material || typeof material.rate !== 'number') {
      throw new Error('Unknown material');
    }

    var safeArea = toNonNegativeNumber(area);
    var preDiscountSum = safeArea * material.rate;
    var pricePerM2 = getEffectiveRate(material, preDiscountSum);
    var calculatedTotalExact = safeArea * pricePerM2;
    var calculatedTotal = Math.round(calculatedTotalExact);
    var minApplied = calculatedTotalExact < PRICING.MIN_ORDER_TOTAL;
    var finalTotal = minApplied ? PRICING.MIN_ORDER_TOTAL : calculatedTotal;
    var discountApplied = !!material.discount &&
      preDiscountSum >= PRICING.CLASSIC.FULL_PRICE_BELOW;

    return {
      materialId: material.id,
      materialName: material.name,
      materialType: material.type,
      area: safeArea,
      baseRate: material.rate,
      preDiscountSum: preDiscountSum,
      pricePerM2: pricePerM2,
      discountCoefficient: material.rate ? pricePerM2 / material.rate : 1,
      discountApplied: discountApplied,
      discountAmount: preDiscountSum - calculatedTotalExact,
      calculatedTotalExact: calculatedTotalExact,
      calculatedTotal: calculatedTotal,
      minOrderTotal: PRICING.MIN_ORDER_TOTAL,
      minApplied: minApplied,
      finalTotal: finalTotal
    };
  }

  return {
    PRICING: PRICING,
    getMaterial: getMaterial,
    getMaterials: getMaterials,
    getClassicRate: getClassicRate,
    getRateCoefficient: getRateCoefficient,
    getSurfaces: getSurfaces,
    getEffectiveRate: getEffectiveRate,
    calculateCeiling: calculateCeiling
  };
});
