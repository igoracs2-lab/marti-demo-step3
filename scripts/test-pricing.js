'use strict';

var assert = require('node:assert/strict');
var pricing = require('../src/data/pricing');

var getMaterial = pricing.getMaterial;
var getClassicRate = pricing.getClassicRate;
var getRateCoefficient = pricing.getRateCoefficient;
var getEffectiveRate = pricing.getEffectiveRate;
var getSurfaces = pricing.getSurfaces;
var calculateCeiling = pricing.calculateCeiling;

var classic = getMaterial('msd-classic');
var premium = getMaterial('premium');
var descor = getMaterial('descor');
var clipso = getMaterial('clipso');
var allMaterials = [classic, premium, descor, clipso];

function close(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    (message || 'value') + ': expected ' + expected + ', got ' + actual
  );
}

assert.ok(classic && premium && descor && clipso, 'all materials exist');
assert.equal(pricing.getMaterials().length, 4, 'exactly four materials');
assert.deepEqual(
  pricing.getMaterials().map(function (material) { return material.name; }),
  ['MSD Classic', 'Premium', 'Descor', 'Clipso'],
  'material names are exact'
);

assert.equal(classic.name, 'MSD Classic');
assert.equal(classic.manufacturer, 'MSD');
assert.equal(classic.country, 'Китай');
assert.equal(classic.warranty, '7 лет');
assert.equal(classic.rate, 1400);
assert.deepEqual(getSurfaces(classic), ['Матовый', 'Сатиновый', 'Глянцевый']);

assert.equal(premium.name, 'Premium');
assert.equal(premium.manufacturer, 'MSD');
assert.equal(premium.country, 'Китай');
assert.equal(premium.warranty, '10 лет');
assert.equal(premium.rate, 1600);
assert.deepEqual(getSurfaces(premium), ['Матовый', 'Сатиновый', 'Глянцевый']);

assert.equal(descor.name, 'Descor');
assert.equal(descor.manufacturer, 'PONGS');
assert.equal(descor.country, 'Германия');
assert.equal(descor.warranty, '10 лет');
assert.equal(descor.rate, 2050);
assert.deepEqual(getSurfaces(descor), []);
assert.equal(descor.kind, 'tissue');

assert.equal(clipso.name, 'Clipso');
assert.equal(clipso.manufacturer, 'CLIPSO');
assert.equal(clipso.country, 'Франция');
assert.equal(clipso.warranty, '10 лет');
assert.equal(clipso.rate, 2900);
assert.deepEqual(getSurfaces(clipso), []);
assert.equal(clipso.kind, 'tissue');

/* MSD Classic scale */
close(getClassicRate(0), 1400, 'classic pre 0');
close(getClassicRate(49999), 1400, 'classic pre 49999');
close(getClassicRate(50000), 1100, 'classic pre 50000');
close(getClassicRate(55000), 1000, 'classic pre 55000');
close(getClassicRate(59999), 900.02, 'classic pre 59999');
close(getClassicRate(60000), 900, 'classic pre 60000');
close(getClassicRate(70000), 900, 'classic pre 70000');
close(getClassicRate(150000), 900, 'classic pre 150000');
close(getRateCoefficient(50000), 1100 / 1400, 'coefficient at 50000');
close(getRateCoefficient(60000), 900 / 1400, 'coefficient at 60000');

/* Same progressive discount for every material */
allMaterials.forEach(function (material) {
  close(getEffectiveRate(material, 0), material.rate, material.id + ' pre 0');
  close(getEffectiveRate(material, 49999), material.rate, material.id + ' pre 49999');
  close(getEffectiveRate(material, 50000), material.rate * 1100 / 1400, material.id + ' pre 50000');
  close(getEffectiveRate(material, 55000), material.rate * 1000 / 1400, material.id + ' pre 55000');
  close(getEffectiveRate(material, 59999), material.rate * 900.02 / 1400, material.id + ' pre 59999');
  close(getEffectiveRate(material, 60000), material.rate * 900 / 1400, material.id + ' pre 60000');
  close(getEffectiveRate(material, 150000), material.rate * 900 / 1400, material.id + ' pre 150000');
  assert.equal(material.discount, true, material.id + ' participates in discount');
});

/* MSD Classic calculations */
var result = calculateCeiling(classic, 5);
assert.equal(result.preDiscountSum, 7000);
assert.equal(result.calculatedTotal, 7000);
assert.equal(result.minApplied, true);
assert.equal(result.finalTotal, 15300);
close(result.pricePerM2, 1400, 'classic area 5 rate');

result = calculateCeiling(classic, 18);
assert.equal(result.calculatedTotal, 25200);
assert.equal(result.minApplied, false);
assert.equal(result.finalTotal, 25200);

result = calculateCeiling(classic, 35);
assert.equal(result.preDiscountSum, 49000);
assert.equal(result.calculatedTotal, 49000);
assert.equal(result.discountApplied, false);

result = calculateCeiling(classic, 36);
assert.equal(result.preDiscountSum, 50400);
close(result.pricePerM2, 1092, 'classic area 36 rate');
assert.equal(result.calculatedTotal, 39312);
assert.equal(result.discountApplied, true);

result = calculateCeiling(classic, 43);
assert.equal(result.preDiscountSum, 60200);
close(result.pricePerM2, 900, 'classic area 43 rate');
assert.equal(result.calculatedTotal, 38700);

result = calculateCeiling(classic, 100);
assert.equal(result.preDiscountSum, 140000);
close(result.pricePerM2, 900, 'classic area 100 rate');
assert.equal(result.calculatedTotal, 90000);

/* Premium participates in the same discount */
result = calculateCeiling(premium, 5);
assert.equal(result.calculatedTotal, 8000);
assert.equal(result.minApplied, true);
assert.equal(result.finalTotal, 15300);
close(result.pricePerM2, 1600, 'premium area 5 rate');

result = calculateCeiling(premium, 18);
assert.equal(result.calculatedTotal, 28800);
assert.equal(result.finalTotal, 28800);
assert.equal(result.discountApplied, false);

result = calculateCeiling(premium, 35);
assert.equal(result.preDiscountSum, 56000);
close(result.pricePerM2, 1120, 'premium area 35 rate');
assert.equal(result.calculatedTotal, 39200);
assert.equal(result.discountApplied, true);

/* Descor uses its own base rate */
result = calculateCeiling(descor, 5);
assert.equal(result.preDiscountSum, 10250);
close(result.pricePerM2, 2050, 'descor area 5 rate');
assert.equal(result.calculatedTotal, 10250);
assert.equal(result.minApplied, true);
assert.equal(result.finalTotal, 15300);

result = calculateCeiling(descor, 18);
assert.equal(result.preDiscountSum, 36900);
close(result.pricePerM2, 2050, 'descor area 18 rate');
assert.equal(result.calculatedTotal, 36900);
assert.equal(result.discountApplied, false);

result = calculateCeiling(descor, 35);
assert.equal(result.preDiscountSum, 71750);
close(result.pricePerM2, 2050 * 900 / 1400, 'descor area 35 rate');
assert.equal(result.calculatedTotal, 46125);
assert.equal(result.discountApplied, true);

result = calculateCeiling(descor, 100);
close(result.pricePerM2, 2050 * 900 / 1400, 'descor area 100 rate');
assert.equal(result.calculatedTotal, 131786);

/* Clipso */
result = calculateCeiling(clipso, 5);
assert.equal(result.preDiscountSum, 14500);
close(result.pricePerM2, 2900, 'clipso area 5 rate');
assert.equal(result.calculatedTotal, 14500);
assert.equal(result.minApplied, true);
assert.equal(result.finalTotal, 15300);

result = calculateCeiling(clipso, 18);
close(result.pricePerM2, 2900 * 1056 / 1400, 'clipso area 18 rate');
assert.equal(result.calculatedTotal, 39374);
assert.equal(result.discountApplied, true);

result = calculateCeiling(clipso, 35);
assert.equal(result.preDiscountSum, 101500);
close(result.pricePerM2, 2900 * 900 / 1400, 'clipso area 35 rate');
assert.equal(result.calculatedTotal, 65250);

/* Minimum order: exactly 15300 and above */
var exactMinMaterial = {
  id: 'test-exact-min',
  name: 'Test exact min',
  type: null,
  rate: 1530,
  discount: false
};
result = calculateCeiling(exactMinMaterial, 10);
assert.equal(result.calculatedTotal, 15300);
assert.equal(result.minApplied, false);
assert.equal(result.finalTotal, 15300);

/* No NaN or negatives for invalid area */
result = calculateCeiling(classic, NaN);
assert.equal(Number.isFinite(result.finalTotal), true);
assert.equal(result.finalTotal, 15300);

result = calculateCeiling(classic, -10);
assert.equal(result.area, 0);
assert.equal(result.finalTotal, 15300);

result = calculateCeiling(classic, '');
assert.equal(result.area, 0);
assert.equal(result.finalTotal, 15300);

console.log('pricing tests: OK');
