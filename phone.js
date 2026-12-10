/*
 * Единый валидатор российских телефонных номеров.
 * Один и тот же файл используется и на клиенте (window.MartiPhone),
 * и на сервере (require('./shared/phone')). Логика идентична.
 *
 * Нормализация к формату +79991234567 и проверка по плану нумерации RU
 * выполняются библиотекой libphonenumber-js с регионом RU.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('libphonenumber-js'));
  } else {
    root.MartiPhone = factory(root.libphonenumber);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (lib) {
  'use strict';

  var PHONE_ERROR = 'Введите корректный российский номер телефона, например +7 (999) 123-45-67.';

  /*
   * Допустимые форматы ввода:
   *   +7 (999) 123-45-67
   *   8 (999) 123-45-67
   *   89991234567
   *   79991234567
   * Возвращает '+79991234567' либо null.
   */
  function normalizeRuPhone(raw) {
    var value = String(raw == null ? '' : raw).trim();
    if (!value) return null;
    // Разрешаем только символы, которые встречаются в номере.
    if (!/^[+0-9()\s-]+$/.test(value)) return null;

    var digits = value.replace(/\D/g, '');
    var hasPlus = value.charAt(0) === '+';

    if (hasPlus) {
      // Международный формат: обязателен код страны 7 и 11 цифр всего.
      if (digits.length !== 11 || digits.charAt(0) !== '7') return null;
    } else if (digits.length === 11 && digits.charAt(0) === '8') {
      digits = '7' + digits.slice(1);
    } else if (digits.length === 11 && digits.charAt(0) === '7') {
      // уже 7XXXXXXXXXX
    } else {
      // Номер без кода страны / неполный / лишние цифры — не принимаем.
      return null;
    }

    if (digits.length !== 11 || digits.charAt(0) !== '7') return null;
    return '+' + digits;
  }

  /*
   * Полная проверка: структура + соответствие плану нумерации RU.
   * Возвращает { valid, normalized, error }.
   */
  function checkRuPhone(raw) {
    if (!lib || typeof lib.parsePhoneNumberFromString !== 'function') {
      return { valid: false, normalized: null, error: 'Не удалось проверить номер телефона. Обновите страницу.' };
    }

    var normalized = normalizeRuPhone(raw);
    if (!normalized) {
      return { valid: false, normalized: null, error: PHONE_ERROR };
    }

    var parsed = null;
    try {
      parsed = lib.parsePhoneNumberFromString(normalized);
    } catch (err) {
      parsed = null;
    }

    // Только российские номера (страна RU) и только валидные по плану нумерации.
    if (!parsed || parsed.country !== 'RU' || typeof parsed.isValid !== 'function' || !parsed.isValid()) {
      return { valid: false, normalized: null, error: PHONE_ERROR };
    }

    return { valid: true, normalized: parsed.number, error: '' };
  }

  return {
    PHONE_ERROR: PHONE_ERROR,
    normalizeRuPhone: normalizeRuPhone,
    checkRuPhone: checkRuPhone
  };
});
