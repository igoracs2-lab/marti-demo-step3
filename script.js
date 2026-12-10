/* =========================================================
   МАРТИ — demo landing · interactions
   ---------------------------------------------------------
   Vanilla JS, без зависимостей и сборки.
   Разделы: header, мобильное меню, калькулятор-визард,
   фильтры портфолио, модалки, lightbox, счётчики,
   активная навигация, reveal-анимации.
   ========================================================= */
(function () {
  'use strict';

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };
  var fmt = new Intl.NumberFormat('ru-RU');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pricingApi = window.MartiPricing;

  /* =========================================================
     LEAD SUBMISSION - единый механизм приёма заявок (сервер /api/lead)
     ========================================================= */
  var CALL_PHONE = '+7 (495) 999-49-02';
  var SUBMIT_ERROR = 'Не удалось отправить заявку. Попробуйте ещё раз через минуту или позвоните по номеру ' + CALL_PHONE + '.';
  var LEAD_ENDPOINT = (typeof window.MARTI_LEAD_ENDPOINT === 'string' && window.MARTI_LEAD_ENDPOINT) ? window.MARTI_LEAD_ENDPOINT : '/api/lead';

  function sendLead(payload) {
    return fetch(LEAD_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok || !data || data.ok !== true) {
          var submissionError = new Error((data && data.error) || 'Lead submission failed');
          if (data && data.fields) submissionError.fields = data.fields;
          throw submissionError;
        }
        return data;
      });
    });
  }

  /* --- Phone validation (libphonenumber-js, регион RU) --- */
  var PHONE_ERROR = 'Введите корректный российский номер телефона, например +7 (999) 123-45-67.';
  var phoneErrorSeq = 0;

  function phoneValidator() {
    if (window.MartiPhone && typeof window.MartiPhone.checkRuPhone === 'function') return window.MartiPhone;
    return null;
  }

  function checkPhoneInput(input) {
    var validator = phoneValidator();
    if (!validator) {
      return { valid: false, normalized: null, error: 'Не удалось проверить номер телефона. Обновите страницу.' };
    }
    return validator.checkRuPhone(input ? input.value : '');
  }

  function ensurePhoneError(input) {
    if (input.__martiPhoneError && input.__martiPhoneError.parentNode) return input.__martiPhoneError;
    var el = document.createElement('span');
    el.className = 'field-error';
    el.id = 'phone-error-' + (++phoneErrorSeq);
    el.setAttribute('role', 'alert');
    el.hidden = true;
    (input.parentElement || input).appendChild(el);
    input.setAttribute('aria-describedby', el.id);
    input.__martiPhoneError = el;
    return el;
  }

  function showPhoneError(input, message) {
    var el = ensurePhoneError(input);
    el.textContent = message || PHONE_ERROR;
    el.hidden = false;
    input.setAttribute('aria-invalid', 'true');
  }

  function clearPhoneError(input) {
    var el = ensurePhoneError(input);
    el.textContent = '';
    el.hidden = true;
    input.removeAttribute('aria-invalid');
  }

  function setSubmitLoading(button) {
    if (!button) return;
    if (!button.getAttribute('data-original-text')) {
      button.setAttribute('data-original-text', button.textContent);
    }
    button.disabled = true;
    button.textContent = 'Отправка...';
  }

  function resetSubmitButton(button) {
    if (!button) return;
    button.disabled = false;
    var text = button.getAttribute('data-original-text');
    if (text) button.textContent = text;
  }

  function setFormError(form, message) {
    if (!form) return;
    var error = form.querySelector('[data-form-error]');
    if (!error) {
      error = document.createElement('p');
      error.className = 'wizard__error';
      error.setAttribute('data-form-error', '');
      error.setAttribute('role', 'alert');
      error.hidden = true;
      form.appendChild(error);
    }
    if (message) {
      error.textContent = message;
      error.hidden = false;
    } else {
      error.textContent = '';
      error.hidden = true;
    }
  }

  /* =========================================================
     HEADER shadow on scroll
     ========================================================= */
  var header = $('#header');
  function onScroll() {
    if (!header) return;
    header.classList.toggle('is-scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* =========================================================
     MOBILE NAV
     ========================================================= */
  var burger = $('#burger');
  var nav = $('#nav');
  function closeNav() {
    if (!nav || !burger) return;
    nav.classList.remove('is-open');
    burger.classList.remove('is-open');
    burger.setAttribute('aria-expanded', 'false');
  }
  if (burger && nav) {
    burger.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      burger.classList.toggle('is-open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    $$('a', nav).forEach(function (a) { a.addEventListener('click', closeNav); });
  }

  /* =========================================================
     CALCULATOR WIZARD
     ========================================================= */
  var STEP_TITLES = ['Тип полотна', 'Площадь', 'Углы', 'Освещение', 'Доп. элементы', 'Доп. услуги', 'Итог'];
  var TOTAL_STEPS = STEP_TITLES.length;

  var wizard = $('#calcWizard');
  var calcForm = $('#calcForm');
  var steps = $$('.wizard__step');
  var dots = $$('.wizard__dots li');
  var wizardCount = $('#wizardCount');
  var wizardTitle = $('#wizardTitle');
  var wizardBar = $('#wizardBar');
  var wizardError = $('#wizardError');
  var wizardSummary = $('#wizardSummary');
  var calcPrice = $('#calcPrice');
  var calcBreakdown = $('#calcBreakdown');
  var calcMinNote = $('#calcMinNote');

  var areaRange = $('#calcAreaRange');
  var areaInput = $('#calcArea');
  var areaOut = $('#calcAreaOut');
  var cornersInput = $('#calcCorners');
  var lightsInput = $('#calcLights');
  var pipesInput = $('#calcPipes');
  var chandelierInput = $('#calcChandelier');
  var corniceInput = $('#calcCornice');
  var demontageInput = $('#calcDemontage');
  var trashInput = $('#calcTrash');
  var designInput = $('#calcDesign');
  var materials = $$('input[name="material"]');
  var surfacePicker = $('#surfacePicker');
  var surfaceInputs = $$('input[name="surface"]');
  var surfaceTissueNote = $('#surfaceTissueNote');
  var prevBtn = $('[data-wizard-prev]');
  var nextBtn = $('[data-wizard-next]');
  var submitBtn = $('[data-wizard-submit]');

  var currentStep = 1;

  function clamp(v, min, max) {
    v = parseInt(v, 10);
    if (isNaN(v)) v = min;
    return Math.min(max, Math.max(min, v));
  }

  function renderMaterialPrices() {
    $$('[data-material-price]').forEach(function (el) {
      var material = pricingApi.getMaterial(el.getAttribute('data-material-price'));
      if (!material) return;
      el.textContent = fmt.format(material.rate) + (el.getAttribute('data-price-suffix') || ' ₽');
    });
  }

  function selectedMaterial() {
    for (var i = 0; i < materials.length; i++) {
      if (materials[i].checked) {
        var selected = pricingApi.getMaterial(materials[i].value);
        if (selected) return selected;
      }
    }
    return pricingApi.getMaterial('msd-classic');
  }

  function selectedSurface(material) {
    var surfaces = material && material.surfaces ? material.surfaces : [];
    if (!surfaces.length) return null;

    for (var i = 0; i < surfaceInputs.length; i++) {
      if (surfaces.indexOf(surfaceInputs[i].value) !== -1 && surfaceInputs[i].checked) {
        return surfaceInputs[i].value;
      }
    }

    for (var j = 0; j < surfaceInputs.length; j++) {
      if (surfaces.indexOf(surfaceInputs[j].value) !== -1) {
        surfaceInputs[j].checked = true;
        return surfaceInputs[j].value;
      }
    }

    return surfaces[0];
  }

  function syncSurfacePicker() {
    var material = selectedMaterial();
    var surfaces = material && material.surfaces ? material.surfaces : [];
    var hasSurfaces = surfaces.length > 0;

    if (surfacePicker) surfacePicker.hidden = !hasSurfaces;
    if (surfaceTissueNote) surfaceTissueNote.hidden = hasSurfaces;

    surfaceInputs.forEach(function (input) {
      var available = hasSurfaces && surfaces.indexOf(input.value) !== -1;
      input.disabled = !available;
      if (input.parentElement) input.parentElement.hidden = !available;
    });

    if (hasSurfaces) selectedSurface(material);
  }

  function setError(msg) {
    if (!wizardError) return;
    if (msg) { wizardError.textContent = msg; wizardError.hidden = false; }
    else { wizardError.hidden = true; wizardError.textContent = ''; }
  }

  /* --- Price animation --- */
  var priceState = { value: 0, raf: null };
  function renderPrice(value) {
    if (calcPrice) calcPrice.textContent = fmt.format(value) + ' ₽';
  }
  function setPrice(value, animate) {
    value = Math.round(value);
    if (!calcPrice) return;
    if (!animate || reduceMotion || !window.requestAnimationFrame) {
      renderPrice(value);
      priceState.value = value;
      return;
    }
    var startValue = priceState.value;
    var start = performance.now(), dur = 320;
    if (priceState.raf) cancelAnimationFrame(priceState.raf);
    function frame(t) {
      var p = Math.min(1, (t - start) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      renderPrice(Math.round(startValue + (value - startValue) * e));
      if (p < 1) { priceState.raf = requestAnimationFrame(frame); }
      else { priceState.value = value; }
    }
    priceState.raf = requestAnimationFrame(frame);
  }

  function readState() {
    var m = selectedMaterial();
    var area = clamp(areaInput ? areaInput.value : 18, 5, 100);
    var corners = clamp(cornersInput ? cornersInput.value : 4, 4, 30);
    var lights = clamp(lightsInput ? lightsInput.value : 0, 0, 40);
    var pipes = clamp(pipesInput ? pipesInput.value : 0, 0, 10);
    var surface = selectedSurface(m);
    return {
      material: m,
      surface: surface,
      surfaceLabel: surface || 'Тканевое полотно',
      area: area,
      corners: corners,
      lights: lights,
      pipes: pipes,
      chandelier: !!(chandelierInput && chandelierInput.checked),
      cornice: !!(corniceInput && corniceInput.checked),
      demontage: !!(demontageInput && demontageInput.checked),
      trash: !!(trashInput && trashInput.checked),
      design: !!(designInput && designInput.checked)
    };
  }

  function computeTotals(s) {
    return pricingApi.calculateCeiling(s.material, s.area);
  }

  function renderBreakdown(s, t) {
    if (!calcBreakdown) return;
    var rows = [];
    rows.push('<div><dt>Материал</dt><dd>' + s.material.name + '</dd></div>');
    rows.push('<div><dt>Поверхность</dt><dd>' + s.surfaceLabel + '</dd></div>');
    rows.push('<div><dt>Площадь</dt><dd>' + s.area + ' м²</dd></div>');
    rows.push('<div><dt>' + (t.discountApplied ? 'Цена за м² со скидкой' : 'Цена за м²') + '</dt><dd>' + fmt.format(Math.round(t.pricePerM2)) + ' ₽</dd></div>');
    if (t.discountApplied) {
      rows.push('<div><dt>Сумма до скидки</dt><dd>' + fmt.format(Math.round(t.preDiscountSum)) + ' ₽</dd></div>');
      rows.push('<div><dt>Скидка за объём</dt><dd>−' + fmt.format(Math.round(t.discountAmount)) + ' ₽</dd></div>');
    }
    rows.push('<div><dt>Расчёт по площади</dt><dd>' + fmt.format(t.calculatedTotal) + ' ₽</dd></div>');
    if (t.minApplied) rows.push('<div><dt>Минимальная стоимость заказа</dt><dd>' + fmt.format(t.minOrderTotal) + ' ₽</dd></div>');
    rows.push('<div><dt>Предварительная стоимость</dt><dd>' + fmt.format(t.finalTotal) + ' ₽</dd></div>');
    calcBreakdown.innerHTML = rows.join('');
  }

  function renderSummary(s, t) {
    if (!wizardSummary) return;
    var rows = [
      ['Материал', s.material.name],
      ['Поверхность', s.surfaceLabel],
      ['Площадь', s.area + ' м²'],
      ['Цена за м²', fmt.format(Math.round(t.pricePerM2)) + ' ₽']
    ];
    if (t.minApplied) rows.push(['Минимальная стоимость заказа', fmt.format(t.minOrderTotal) + ' ₽']);
    rows.push(['Предварительная стоимость', fmt.format(t.finalTotal) + ' ₽']);
    rows.push(['Углы', s.corners + ' шт']);
    if (s.lights) rows.push(['Светильники', s.lights + ' шт']);

    var elements = [];
    if (s.chandelier) elements.push('люстра с установкой');
    if (s.pipes) elements.push('обход труб — ' + s.pipes + ' шт');
    if (s.cornice) elements.push('карнизы / скрытая гардина');
    if (elements.length) rows.push(['Доп. элементы', elements.join(', ')]);

    var services = [];
    if (s.demontage) services.push('демонтаж');
    if (s.trash) services.push('вынос мусора');
    if (s.design) services.push('дизайн освещения');
    if (services.length) rows.push(['Доп. услуги', services.join(', ') + ' (уточним)']);

    var html = '';
    rows.forEach(function (r) {
      html += '<div class="wizard__summary-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>';
    });
    wizardSummary.innerHTML = html;
  }

  function updateCalc(animate) {
    var s = readState();
    var t = computeTotals(s);

    if (areaRange) areaRange.value = s.area;
    if (areaOut) areaOut.textContent = s.area + ' м²';

    setPrice(t.finalTotal, animate);
    renderBreakdown(s, t);
    renderSummary(s, t);
    if (calcMinNote) calcMinNote.hidden = !t.minApplied;
  }

  /* --- Step navigation --- */
  function showStep(n, focus) {
    currentStep = Math.min(TOTAL_STEPS, Math.max(1, n));
    steps.forEach(function (step) {
      var active = parseInt(step.getAttribute('data-step'), 10) === currentStep;
      step.classList.toggle('is-active', active);
    });
    if (wizardCount) wizardCount.textContent = 'Шаг ' + currentStep + ' из ' + TOTAL_STEPS;
    if (wizardTitle) wizardTitle.textContent = STEP_TITLES[currentStep - 1];
    if (wizardBar) wizardBar.style.width = (currentStep / TOTAL_STEPS * 100).toFixed(2) + '%';
    var progress = $('.wizard__progress');
    if (progress) progress.setAttribute('aria-valuenow', String(currentStep));

    dots.forEach(function (dot, i) {
      dot.classList.toggle('is-active', i === currentStep - 1);
      dot.classList.toggle('is-done', i < currentStep - 1);
    });

    if (prevBtn) prevBtn.hidden = currentStep === 1;
    if (nextBtn) nextBtn.hidden = currentStep === TOTAL_STEPS;
    if (submitBtn) submitBtn.hidden = currentStep !== TOTAL_STEPS;

    setError('');
    updateCalc(false);

    if (focus) {
      var activeStep = $('.wizard__step.is-active');
      var field = activeStep ? activeStep.querySelector('input, button') : null;
      if (field) { try { field.focus({ preventScroll: true }); } catch (err) { field.focus(); } }
    }
  }

  function validateStep(n) {
    setError('');
    if (n === 2) {
      var a = parseInt(areaInput ? areaInput.value : '', 10);
      if (isNaN(a) || a < 5 || a > 100) { setError('Укажите площадь от 5 до 100 м².'); if (areaInput) areaInput.focus(); return false; }
    }
    if (n === 3) {
      var c = parseInt(cornersInput ? cornersInput.value : '', 10);
      if (isNaN(c) || c < 4 || c > 30) { setError('Количество углов — от 4 до 30.'); if (cornersInput) cornersInput.focus(); return false; }
    }
    if (n === 4) {
      var l = parseInt(lightsInput ? lightsInput.value : '', 10);
      if (isNaN(l) || l < 0 || l > 40) { setError('Светильники — от 0 до 40 шт.'); if (lightsInput) lightsInput.focus(); return false; }
    }
    if (n === 5) {
      var p = parseInt(pipesInput ? pipesInput.value : '', 10);
      if (isNaN(p) || p < 0 || p > 10) { setError('Обход труб — от 0 до 10 шт.'); if (pipesInput) pipesInput.focus(); return false; }
    }
    return true;
  }

  function goNext() {
    if (!validateStep(currentStep)) return;
    if (currentStep < TOTAL_STEPS) showStep(currentStep + 1, true);
  }

  if (nextBtn) nextBtn.addEventListener('click', goNext);
  if (prevBtn) prevBtn.addEventListener('click', function () { showStep(currentStep - 1, true); });

  $$('[data-wizard-jump]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      showStep(TOTAL_STEPS, true);
      var section = $('#calculator');
      if (section) section.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    });
  });

  /* --- Inputs --- */
  if (areaRange) {
    areaRange.addEventListener('input', function () {
      if (areaInput) areaInput.value = areaRange.value;
      updateCalc(true);
    });
  }
  if (areaInput) {
    areaInput.addEventListener('input', function () {
      if (areaRange) areaRange.value = clamp(areaInput.value, 5, 100);
      updateCalc(true);
    });
    areaInput.addEventListener('change', function () {
      areaInput.value = clamp(areaInput.value, 5, 100);
      updateCalc(true);
    });
  }
  [[cornersInput, 4, 30], [lightsInput, 0, 40], [pipesInput, 0, 10]].forEach(function (pair) {
    var el = pair[0];
    if (!el) return;
    el.addEventListener('input', function () { updateCalc(true); });
    el.addEventListener('change', function () {
      el.value = clamp(el.value, pair[1], pair[2]);
      updateCalc(true);
    });
  });
  [chandelierInput, corniceInput, demontageInput, trashInput, designInput].forEach(function (el) {
    if (el) el.addEventListener('change', function () { updateCalc(true); });
  });
  materials.forEach(function (m) {
    m.addEventListener('change', function () {
      syncSurfacePicker();
      updateCalc(true);
    });
  });
  surfaceInputs.forEach(function (input) {
    input.addEventListener('change', function () { updateCalc(true); });
  });

  function calcMessage(name, phone) {
    var s = readState();
    var t = computeTotals(s);
    var extras = [];
    if (s.chandelier) extras.push('люстра с установкой');
    if (s.pipes) extras.push('обход труб: ' + s.pipes + ' шт');
    if (s.cornice) extras.push('карнизы / скрытая гардина');

    var services = [];
    if (s.demontage) services.push('демонтаж старого потолка');
    if (s.trash) services.push('вынос мусора');
    if (s.design) services.push('дизайн-проект освещения');

    var lines = [
      'Новая заявка с калькулятора',
      'Имя: ' + name,
      'Телефон: ' + phone,
      'Материал: ' + s.material.name,
      'Поверхность: ' + s.surfaceLabel,
      'Площадь: ' + s.area + ' м²',
      'Цена за м²: ' + fmt.format(Math.round(t.pricePerM2)) + ' ₽'
    ];

    if (t.discountApplied) {
      lines.push('Сумма до скидки: ' + fmt.format(Math.round(t.preDiscountSum)) + ' ₽');
      lines.push('Скидка за объём: ' + fmt.format(Math.round(t.discountAmount)) + ' ₽');
    }

    lines.push('Предварительная стоимость потолка: ' + fmt.format(t.finalTotal) + ' ₽');
    if (t.minApplied) lines.push('Применена минимальная стоимость заказа: ' + fmt.format(t.minOrderTotal) + ' ₽');
    lines.push('Количество углов: ' + s.corners);
    lines.push('Светильники: ' + s.lights + ' шт');
    lines.push('Доп. элементы: ' + (extras.length ? extras.join(', ') : 'нет'));
    lines.push('Доп. услуги: ' + (services.length ? services.join(', ') : 'нет'));
    lines.push('Стоимость дополнительных работ рассчитывается индивидуально. Менеджер уточнит детали и сообщит итоговую стоимость после звонка.');

    return lines.join('\n');
  }

  /* =========================================================
     CONSENT (152-ФЗ) — отдельное согласие на обработку ПДн
     ========================================================= */
  var CONSENT_VERSION = '2026-12-09';

  /* Строка-подтверждение факта получения согласия:
     фиксируется вместе с заявкой (ст. 9 ч. 3 152-ФЗ). */
  function consentProof() {
    return 'Согласие на обработку ПДн: подтверждено (версия ' +
      CONSENT_VERSION + ', ' + new Date().toISOString() + ')';
  }

  /* Привязывает чекбокс к кнопке отправки: кнопка заблокирована,
     пока согласие не отмечено, и снова блокируется при снятии галочки. */
  function initConsentField(form) {
    if (!form) return null;
    var consent = form.querySelector('[data-consent]');
    var submit = form.querySelector('button[type="submit"]');
    if (!consent || !submit) return null;
    function sync() { submit.disabled = !consent.checked; }
    consent.addEventListener('change', sync);
    sync();
    return { consent: consent, submit: submit, sync: sync };
  }

  var calcConsent = initConsentField(calcForm);

  $$('.lead-form').forEach(function (form) { initConsentField(form); });

  /* --- Wizard submit --- */
  if (calcForm) {
    calcForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (currentStep !== TOTAL_STEPS) { goNext(); return; }

      var name = calcForm.querySelector('input[name="name"]');
      var phone = calcForm.querySelector('input[data-phone]');
      var ok = true;
      if (name && !name.value.trim()) { name.setAttribute('aria-invalid', 'true'); name.focus(); ok = false; }
      else if (name) name.removeAttribute('aria-invalid');

      var phoneCheck = phone ? checkPhoneInput(phone) : { valid: true, normalized: '' };
      if (phone && !phoneCheck.valid) {
        showPhoneError(phone, phoneCheck.error);
        if (ok) phone.focus();
        ok = false;
      } else if (phone) {
        clearPhoneError(phone);
      }

      if (!ok) { setError('Проверьте имя и номер телефона.'); return; }

      if (calcConsent && !calcConsent.consent.checked) {
        setError('Подтвердите согласие на обработку персональных данных.');
        calcConsent.consent.focus();
        return;
      }

      var submit = calcForm.querySelector('button[type="submit"]');
      setError('');
      setSubmitLoading(submit);
      var leadPayload = {
        form: 'calculator',
        name: name ? name.value.trim() : '',
        phone: phoneCheck.normalized || '',
        details: calcMessage(name ? name.value.trim() : '', phoneCheck.normalized || ''),
        consentGiven: true,
        consentVersion: CONSENT_VERSION,
        consentAt: new Date().toISOString()
      };
      sendLead(leadPayload)
        .then(function () {
          var success = wizard ? $('.wizard__success', wizard) : null;
          calcForm.hidden = true;
          if (success) {
            success.hidden = false;
            success.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
          }
        })
        .catch(function (err) {
          if (err && err.fields && err.fields.indexOf('phone') !== -1 && phone) showPhoneError(phone, PHONE_ERROR);
          setError(SUBMIT_ERROR);
          resetSubmitButton(submit);
          if (calcConsent) calcConsent.sync();
        });
    });
  }

  renderMaterialPrices();
  syncSurfacePicker();
  if (wizard) showStep(1, false);

  /* =========================================================
     PHONE MASK
     ========================================================= */
  function maskPhone(input) {
    var digits = input.value.replace(/\D/g, '');
    if (digits[0] === '8') digits = '7' + digits.slice(1);
    if (digits[0] !== '7') digits = '7' + digits;
    digits = digits.slice(0, 11);

    var out = '+7';
    if (digits.length > 1) out += ' (' + digits.slice(1, 4);
    if (digits.length >= 4) out += ') ' + digits.slice(4, 7);
    if (digits.length >= 7) out += '-' + digits.slice(7, 9);
    if (digits.length >= 9) out += '-' + digits.slice(9, 11);

    input.value = out;
  }
  $$('input[data-phone]').forEach(function (input) {
    input.addEventListener('input', function () { maskPhone(input); });
    input.addEventListener('focus', function () { if (!input.value) input.value = '+7 ('; });
    input.addEventListener('blur', function () {
      if (input.value.replace(/\D/g, '').length <= 1) input.value = '';
    });
  });

  /* Валидация телефона (libphonenumber-js, RU) для всех полей с data-phone */
  $$('input[data-phone]').forEach(function (input) {
    input.addEventListener('blur', function () {
      if (!input.value.trim()) { clearPhoneError(input); return; }
      var result = checkPhoneInput(input);
      if (!result.valid) showPhoneError(input, result.error);
      else clearPhoneError(input);
    });
    input.addEventListener('input', function () {
      if (input.getAttribute('aria-invalid') === 'true') {
        var result = checkPhoneInput(input);
        if (result.valid) clearPhoneError(input);
      }
    });
  });

  /* =========================================================
     MODALS
     ========================================================= */
  var lastFocused = null;

  function anyModalOpen() { return $$('.modal.is-open').length > 0; }

  function openModal(id, title) {
    var modal = document.getElementById('modal-' + id);
    if (!modal) return;
    lastFocused = document.activeElement;

    if (id === 'lead') {
      var titleEl = $('#leadModalTitle');
      if (titleEl) titleEl.textContent = title || 'Заказать бесплатный замер';
      var form = $('.lead-form', modal);
      var success = $('.form-success', modal);
      if (form) {
        form.hidden = false;
        form.reset();
        setFormError(form, '');
        resetSubmitButton(form.querySelector('button[type="submit"]'));
        var consent = form.querySelector('[data-consent]');
        var submitBtn = form.querySelector('button[type="submit"]');
        if (consent && submitBtn) submitBtn.disabled = !consent.checked;
      }
      if (success) success.hidden = true;
    }

    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    var focusable = modal.querySelector('input, button, a, [tabindex]');
    if (focusable) setTimeout(function () { focusable.focus(); }, 60);
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    if (!anyModalOpen()) {
      document.body.style.overflow = '';
      if (lastFocused && lastFocused.focus) lastFocused.focus();
    }
  }

  $$('[data-modal]').forEach(function (trigger) {
    trigger.addEventListener('click', function (e) {
      e.preventDefault();
      openModal(trigger.getAttribute('data-modal'), trigger.getAttribute('data-title'));
    });
  });

  $$('.modal').forEach(function (modal) {
    $$('[data-close]', modal).forEach(function (btn) {
      btn.addEventListener('click', function () { closeModal(modal); });
    });
  });

  /* =========================================================
     LEAD FORMS
     ========================================================= */
  function leadFormTitle(form) {
    var modal = form.closest ? form.closest('.modal') : null;
    var scope = modal || form.parentElement;
    var heading = scope ? scope.querySelector('h3') : null;
    var title = heading ? heading.textContent.trim() : '';
    return title || 'Заявка с сайта';
  }

  function leadMessage(form, name, phone, comment) {
    return [
      'Новая заявка с сайта',
      'Форма: ' + leadFormTitle(form),
      'Имя: ' + name,
      'Телефон: ' + phone,
      'Комментарий: ' + (comment || '—')
    ].join('\n');
  }

  $$('.lead-form').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var name = form.querySelector('input[name="name"]');
      var phone = form.querySelector('input[data-phone]');
      var ok = true;

      if (name && !name.value.trim()) {
        name.setAttribute('aria-invalid', 'true');
        name.focus();
        ok = false;
      } else if (name) { name.removeAttribute('aria-invalid'); }

      var phoneCheck = phone ? checkPhoneInput(phone) : { valid: true, normalized: '' };
      if (phone && !phoneCheck.valid) {
        showPhoneError(phone, phoneCheck.error);
        if (ok) phone.focus();
        ok = false;
      } else if (phone) {
        clearPhoneError(phone);
      }

      if (!ok) return;

      var consent = form.querySelector('[data-consent]');
      if (consent && !consent.checked) {
        setFormError(form, 'Подтвердите согласие на обработку персональных данных.');
        consent.focus();
        return;
      }

      var comment = form.querySelector('input[name="comment"], textarea[name="comment"]');
      var submit = form.querySelector('button[type="submit"]');
      setFormError(form, '');
      setSubmitLoading(submit);
      var leadPayload = {
        form: 'lead',
        title: leadFormTitle(form),
        name: name ? name.value.trim() : '',
        phone: phoneCheck.normalized || '',
        comment: comment ? comment.value.trim() : '',
        details: leadMessage(form, name ? name.value.trim() : '', phoneCheck.normalized || '', comment ? comment.value.trim() : ''),
        consentGiven: true,
        consentVersion: CONSENT_VERSION,
        consentAt: new Date().toISOString()
      };
      sendLead(leadPayload)
        .then(function () {
          var success = form.parentElement ? form.parentElement.querySelector('.form-success') : null;
          form.hidden = true;
          if (success) success.hidden = false;
        })
        .catch(function (err) {
          if (err && err.fields && err.fields.indexOf('phone') !== -1 && phone) showPhoneError(phone, PHONE_ERROR);
          setFormError(form, SUBMIT_ERROR);
          resetSubmitButton(submit);
          if (consent) submit.disabled = !consent.checked;
        });
    });
  });

  /* =========================================================
     PROJECT MODAL
     ========================================================= */
  var ROOM_LABELS = { living: 'Гостиная', kitchen: 'Кухня', bedroom: 'Спальня', bathroom: 'Санузел', hall: 'Зал' };
  var CEILING_LABELS = { matte: 'Матовый', glossy: 'Глянцевый', twolevel: 'Двухуровневый', shadow: 'Теневой', print: 'Фотопечать' };
  var currentProjectTitle = '';

  function openProject(work) {
    var img = work.querySelector('img');
    var projectImg = $('#projectImg');
    if (projectImg) { projectImg.src = work.getAttribute('data-img') || ''; projectImg.alt = img ? img.alt : ''; }
    var setText = function (sel, val) { var el = $(sel); if (el) el.textContent = val || '—'; };
    setText('#projectRoom', ROOM_LABELS[work.getAttribute('data-room')] || 'Проект');
    setText('#projectTitle', work.getAttribute('data-title'));
    setText('#projectDesc', work.getAttribute('data-desc'));
    setText('#projectArea', work.getAttribute('data-area'));
    setText('#projectCeiling', CEILING_LABELS[work.getAttribute('data-ceiling')] || '—');
    setText('#projectMaterials', work.getAttribute('data-materials'));
    currentProjectTitle = work.getAttribute('data-title') || 'проект';
    openModal('project');
  }

  $$('.work').forEach(function (work) {
    work.addEventListener('click', function () { openProject(work); });
  });

  var projectCta = $('#projectCta');
  if (projectCta) {
    projectCta.addEventListener('click', function () {
      var title = currentProjectTitle;
      closeModal($('#modal-project'));
      openModal('lead', 'Хочу такой же: ' + title);
      var comment = $('#modal-lead input[name="comment"]');
      if (comment) comment.value = 'Как на фото: ' + title;
    });
  }

  /* =========================================================
     PORTFOLIO FILTERS
     ========================================================= */
  var filterState = { room: 'all', ceiling: 'all' };
  var worksGrid = $('#worksGrid');
  var worksEmpty = $('#worksEmpty');

  function applyFilters() {
    if (!worksGrid) return;
    var visible = 0;
    $$('.work', worksGrid).forEach(function (work) {
      var matchRoom = filterState.room === 'all' || work.getAttribute('data-room') === filterState.room;
      var matchCeiling = filterState.ceiling === 'all' || work.getAttribute('data-ceiling') === filterState.ceiling;
      var show = matchRoom && matchCeiling;
      work.hidden = !show;
      if (show) visible++;
    });
    if (worksEmpty) worksEmpty.hidden = visible > 0;
  }

  $$('.works-filter__group').forEach(function (group) {
    var groupName = group.getAttribute('data-filter-group');
    $$('.chip', group).forEach(function (chip) {
      chip.setAttribute('aria-pressed', chip.classList.contains('is-active') ? 'true' : 'false');
      chip.addEventListener('click', function () {
        filterState[groupName] = chip.getAttribute('data-filter');
        $$('.chip', group).forEach(function (c) {
          var active = c === chip;
          c.classList.toggle('is-active', active);
          c.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        applyFilters();
      });
    });
  });
  applyFilters();

  /* =========================================================
     LIGHTBOX (сертификаты)
     ========================================================= */
  var lb = $('#lightbox');
  var lbImg = $('#lightboxImg');
  var lbCaption = $('#lightboxCaption');
  var gallery = [];
  var lbIndex = 0;

  $$('.cert').forEach(function (item) {
    gallery.push({
      img: item.getAttribute('data-img'),
      caption: item.getAttribute('data-caption') || '',
      alt: item.querySelector('img') ? item.querySelector('img').alt : ''
    });
  });

  function openLightbox(index) {
    if (!lb || !gallery.length) return;
    lbIndex = (index + gallery.length) % gallery.length;
    var item = gallery[lbIndex];
    lbImg.src = item.img;
    lbImg.alt = item.alt;
    lbCaption.textContent = item.caption;
    lb.classList.add('is-open');
    lb.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    if (!lb) return;
    lb.classList.remove('is-open');
    lb.setAttribute('aria-hidden', 'true');
    if (!anyModalOpen()) document.body.style.overflow = '';
  }

  $$('.cert').forEach(function (item, index) {
    item.addEventListener('click', function () { openLightbox(index); });
  });

  if (lb) {
    $$('[data-lb-close]', lb).forEach(function (b) { b.addEventListener('click', closeLightbox); });
    var prev = $('[data-lb-prev]', lb);
    var next = $('[data-lb-next]', lb);
    if (prev) prev.addEventListener('click', function () { openLightbox(lbIndex - 1); });
    if (next) next.addEventListener('click', function () { openLightbox(lbIndex + 1); });
    lb.addEventListener('click', function (e) { if (e.target === lb) closeLightbox(); });
  }

  /* =========================================================
     KEYBOARD
     ========================================================= */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (lb && lb.classList.contains('is-open')) { closeLightbox(); return; }
      var open = $$('.modal.is-open');
      if (open.length) closeModal(open[open.length - 1]);
    }
    if (lb && lb.classList.contains('is-open')) {
      if (e.key === 'ArrowLeft') openLightbox(lbIndex - 1);
      if (e.key === 'ArrowRight') openLightbox(lbIndex + 1);
    }
  });

  /* =========================================================
     COOKIE NOTICE
     ========================================================= */
  var cookie = $('#cookie');
  var cookieAccept = $('#cookieAccept');
  var COOKIE_KEY = 'marti_cookie_ok';
  function cookieAccepted() {
    try { return localStorage.getItem(COOKIE_KEY) === '1'; } catch (err) { return false; }
  }
  if (cookie && !cookieAccepted()) {
    setTimeout(function () { cookie.hidden = false; }, 900);
  }
  if (cookieAccept && cookie) {
    cookieAccept.addEventListener('click', function () {
      cookie.hidden = true;
      try { localStorage.setItem(COOKIE_KEY, '1'); } catch (err) {}
    });
  }

  /* =========================================================
     YANDEX MAP WIDGET — загрузка только после действия
     (выбор не сохраняется: при новом визите карта снова не загружена)
     ========================================================= */
  var mapWidget = $('[data-map-widget]');
  if (mapWidget) {
    var mapIframe = mapWidget.querySelector('iframe[data-src]');
    var mapLoadBtn = mapWidget.querySelector('[data-map-load]');
    if (mapIframe && mapLoadBtn) {
      mapLoadBtn.addEventListener('click', function () {
        if (!mapIframe.getAttribute('src')) {
          var mapSrc = mapIframe.getAttribute('data-src');
          if (mapSrc) mapIframe.setAttribute('src', mapSrc);
        }
        mapWidget.classList.add('is-loaded');
      });
    }
  }

  /* =========================================================
     REVIEWS — реальные отзывы с Яндекс Карт
     ========================================================= */
  var reviewsList = $('#reviewsList');
  var reviewsFilter = $('#reviewsFilter');
  var reviewsMeta = $('#reviewsMeta');
  var reviewsNav = $('#reviewsNav');
  var reviewsDots = $('#reviewsDots');
  var reviewsCounter = $('#reviewsCounter');
  var reviewsPrev = $('[data-reviews-prev]');
  var reviewsNext = $('[data-reviews-next]');
  var reviewsData = Array.isArray(window.MARTI_REVIEWS) ? window.MARTI_REVIEWS : [];
  var reviewsSummary = window.MARTI_REVIEWS_SUMMARY || null;
  var reviewsRaf = 0;
  var reviewsResizeTimer = 0;

  function initials(name) {
    var parts = String(name || '').replace(/\s+/g, ' ').trim().split(' ');
    var out = '';
    for (var i = 0; i < parts.length && out.length < 2; i++) {
      if (parts[i]) out += parts[i].charAt(0).toUpperCase();
    }
    return out || '?';
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === 'string') node.textContent = text;
    return node;
  }

  function renderStars(rating) {
    var wrap = el('div', 'review__stars');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', rating + ' из 5');
    for (var i = 1; i <= 5; i++) {
      var filled = i <= rating;
      var star = el('span', 'review__star ' + (filled ? 'is-filled' : 'is-empty'), filled ? '★' : '☆');
      star.setAttribute('aria-hidden', 'true');
      wrap.appendChild(star);
    }
    return wrap;
  }

  function renderReview(review) {
    var figure = el('figure', 'review');
    figure.setAttribute('data-source', 'yandex');
    figure.setAttribute('role', 'group');
    figure.setAttribute('aria-roledescription', 'отзыв');

    var head = el('figcaption', 'review__head');
    var avatar = el('div', 'review__avatar');
    avatar.setAttribute('aria-hidden', 'true');
    if (review.avatar) {
      var img = document.createElement('img');
      img.src = review.avatar;
      img.alt = '';
      img.width = 48;
      img.height = 48;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', function () {
        if (img.parentNode) img.parentNode.removeChild(img);
        if (!avatar.querySelector('.review__initials')) {
          avatar.appendChild(el('span', 'review__initials', initials(review.author)));
        }
      });
      avatar.appendChild(img);
    } else {
      avatar.appendChild(el('span', 'review__initials', initials(review.author)));
    }

    var person = el('div', 'review__person');
    var name = el('span', 'review__name', review.author || 'Клиент');
    var date = el('time', 'review__date', review.date || '');
    if (review.dateIso) date.setAttribute('datetime', review.dateIso);
    person.appendChild(name);
    person.appendChild(date);
    head.appendChild(avatar);
    head.appendChild(person);
    head.appendChild(el('span', 'review__source', review.source || 'Яндекс Карты'));
    figure.appendChild(head);

    figure.appendChild(renderStars(review.rating || 0));

    var text = document.createElement('blockquote');
    text.className = 'review__text';
    text.textContent = review.text || '';
    figure.appendChild(text);

    if (review.reply) {
      var reply = el('div', 'review__reply');
      var label = el('div', 'review__reply-label');
      label.appendChild(el('span', '', 'Ответ организации'));
      if (review.replyDate) label.appendChild(el('span', 'review__reply-date', review.replyDate));
      reply.appendChild(label);
      reply.appendChild(el('div', 'review__reply-text', review.reply));
      figure.appendChild(reply);
    }

    return figure;
  }

  function renderReviewsMeta() {
    if (!reviewsMeta) return;
    if (!reviewsSummary || !reviewsSummary.orgUrl) return;

    var link = el('a', 'reviews__source-link', 'Смотреть на Яндекс Картах ↗');
    link.href = reviewsSummary.orgUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    reviewsMeta.appendChild(link);
  }

  var reviewPlaceholders = {
    pravda: {
      source: 'pravda',
      badge: 'Правда клиентов',
      title: 'Натяжные потолки «Марти»',
      subtitle: 'Архив отзывов 2014–2017 гг.',
      initials: 'ПК',
      text: 'На портале «Правда клиентов» собраны отзывы о компании «Марти» из Щёлково за 2014–2017 годы. Актуальные отзывы доступны в карточке организации на портале.',
      cta: 'Открыть карточку на портале',
      url: 'https://pravda-klientov.ru/company/marti-2'
    },
    potolochek: {
      source: 'potolochek',
      badge: 'Potolochek.su',
      title: 'Марти, ООО',
      subtitle: 'Отраслевой каталог натяжных потолков',
      initials: 'PS',
      text: '«Марти, ООО» представлено в отраслевом каталоге натяжных потолков Potolochek.su В карточке компании указаны контакты, ассортимент и информация о производителе.',
      cta: 'Открыть каталог Potolochek.su',
      url: 'https://msk.potolochek.su/node/44'
    }
  };

  function renderReviewPlaceholder(key) {
    var data = reviewPlaceholders[key];
    if (!data) return null;

    var figure = el('figure', 'review review--placeholder');
    figure.setAttribute('data-source', data.source);
    figure.setAttribute('role', 'group');
    figure.setAttribute('aria-roledescription', 'источник отзывов');

    var head = el('figcaption', 'review__head');
    var avatar = el('div', 'review__avatar');
    avatar.setAttribute('aria-hidden', 'true');
    avatar.appendChild(el('span', 'review__initials', data.initials));

    var person = el('div', 'review__person');
    person.appendChild(el('span', 'review__name', data.title));
    person.appendChild(el('span', 'review__date', data.subtitle));

    head.appendChild(avatar);
    head.appendChild(person);
    head.appendChild(el('span', 'review__source', data.badge));
    figure.appendChild(head);

    figure.appendChild(el('blockquote', 'review__text', data.text));

    var link = el('a', 'btn btn--ghost btn--sm review__placeholder-link', data.cta);
    link.href = data.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    figure.appendChild(link);

    return figure;
  }

  function renderReviewsList() {
    if (!reviewsList) return;
    if (!reviewsData.length) {
      reviewsList.appendChild(el('p', 'reviews__empty', 'Отзывы временно недоступны.'));
      return;
    }
    var frag = document.createDocumentFragment();
    reviewsData.forEach(function (review) {
      frag.appendChild(renderReview(review));
    });
    reviewsList.appendChild(frag);
  }

  function renderReviewPlaceholders() {
    if (!reviewsList) return;
    Object.keys(reviewPlaceholders).forEach(function (key) {
      var card = renderReviewPlaceholder(key);
      if (card) reviewsList.appendChild(card);
    });
  }

  function reviewCards() {
    return reviewsList ? $$('.review', reviewsList).filter(function (card) { return !card.hidden; }) : [];
  }

  function reviewsVisibleCount() {
    return window.matchMedia && window.matchMedia('(max-width: 900px)').matches ? 1 : 3;
  }

  function reviewsCardStep() {
    var cards = reviewCards();
    if (!cards.length) return 0;
    var styles = window.getComputedStyle(reviewsList);
    var gap = parseFloat(styles.columnGap || styles.gap) || 0;
    return cards[0].getBoundingClientRect().width + gap;
  }

  function reviewsPageStep() {
    return reviewsCardStep() * reviewsVisibleCount();
  }

  function reviewsPageCount() {
    return Math.max(1, Math.ceil(reviewCards().length / reviewsVisibleCount()));
  }

  function reviewsMaxScroll() {
    return Math.max(0, reviewsList.scrollWidth - reviewsList.clientWidth);
  }

  function updateReviewsHeight() {
    if (!reviewsList) return;
    var cards = reviewCards();
    if (!cards.length) return;
    var listRect = reviewsList.getBoundingClientRect();
    var maxH = 0;
    for (var i = 0; i < cards.length; i++) {
      var rect = cards[i].getBoundingClientRect();
      var overlap = Math.min(rect.right, listRect.right) - Math.max(rect.left, listRect.left);
      if (overlap > 8) maxH = Math.max(maxH, cards[i].offsetHeight);
    }
    if (maxH > 0) reviewsList.style.height = Math.ceil(maxH) + 'px';
  }

  function buildReviewsDots() {
    if (!reviewsDots) return;
    reviewsDots.innerHTML = '';
    var pages = reviewsPageCount();
    for (var i = 0; i < pages; i++) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'reviews__dot';
      dot.setAttribute('data-reviews-page', String(i));
      dot.setAttribute('aria-label', 'Страница ' + (i + 1));
      dot.setAttribute('aria-controls', 'reviewsList');
      reviewsDots.appendChild(dot);
    }
  }

  function updateReviewsNav() {
    if (!reviewsList) return;
    var pages = reviewsPageCount();
    var max = reviewsMaxScroll();
    var step = reviewsPageStep();
    var index = step > 0 ? Math.round(reviewsList.scrollLeft / step) : 0;
    if (max > 0 && reviewsList.scrollLeft >= max - 2) index = pages - 1;
    index = Math.max(0, Math.min(pages - 1, index));

    if (reviewsCounter) {
      reviewsCounter.textContent = (index + 1) + ' / ' + pages;
    }
    if (reviewsDots) {
      $$('.reviews__dot', reviewsDots).forEach(function (dot, i) {
        dot.classList.toggle('is-active', i === index);
        if (i === index) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      });
    }
    if (reviewsPrev) reviewsPrev.disabled = reviewsList.scrollLeft <= 2;
    if (reviewsNext) reviewsNext.disabled = max <= 2 || reviewsList.scrollLeft >= max - 2;
    if (reviewsNav) reviewsNav.hidden = pages <= 1 && max <= 2;
  }

  function scrollReviewsTo(left) {
    var behavior = reduceMotion ? 'auto' : 'smooth';
    if (reviewsList.scrollTo) {
      reviewsList.scrollTo({ left: left, behavior: behavior });
    } else {
      reviewsList.scrollLeft = left;
    }
  }

  function scrollReviewsByPage(dir) {
    var delta = reviewsPageStep() * dir;
    var behavior = reduceMotion ? 'auto' : 'smooth';
    if (reviewsList.scrollBy) {
      reviewsList.scrollBy({ left: delta, behavior: behavior });
    } else {
      reviewsList.scrollLeft += delta;
    }
  }

  function onReviewsScroll() {
    if (reviewsRaf) return;
    reviewsRaf = requestAnimationFrame(function () {
      reviewsRaf = 0;
      updateReviewsHeight();
      updateReviewsNav();
    });
  }

  var reviewSourceState = 'all';

  function applyReviewFilter() {
    if (!reviewsList) return;
    $$('.review', reviewsList).forEach(function (card) {
      var source = card.getAttribute('data-source') || 'yandex';
      var show = reviewSourceState === 'all'
        ? !card.classList.contains('review--placeholder')
        : source === reviewSourceState;
      card.hidden = !show;
    });
    reviewsList.scrollLeft = 0;
    buildReviewsDots();
    updateReviewsHeight();
    updateReviewsNav();
  }

  renderReviewsMeta();
  renderReviewsList();
  renderReviewPlaceholders();

  if (reviewsFilter) {
    $$('[data-review-source]', reviewsFilter).forEach(function (tab) {
      tab.addEventListener('click', function () {
        reviewSourceState = tab.getAttribute('data-review-source') || 'all';
        $$('[data-review-source]', reviewsFilter).forEach(function (item) {
          var active = item === tab;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        applyReviewFilter();
      });
    });
  }

  if (reviewsList) {
    applyReviewFilter();
    reviewsList.addEventListener('scroll', onReviewsScroll, { passive: true });

    if (reviewsPrev) reviewsPrev.addEventListener('click', function () { scrollReviewsByPage(-1); });
    if (reviewsNext) reviewsNext.addEventListener('click', function () { scrollReviewsByPage(1); });
    if (reviewsDots) {
      reviewsDots.addEventListener('click', function (event) {
        var target = event.target;
        var page = target && target.getAttribute ? target.getAttribute('data-reviews-page') : null;
        if (page === null) return;
        var index = parseInt(page, 10);
        if (isNaN(index)) return;
        scrollReviewsTo(Math.min(index * reviewsPageStep(), reviewsMaxScroll()));
      });
    }

    window.addEventListener('resize', function () {
      clearTimeout(reviewsResizeTimer);
      reviewsResizeTimer = setTimeout(function () {
        buildReviewsDots();
        updateReviewsHeight();
        updateReviewsNav();
      }, 120);
    });
    window.addEventListener('load', function () {
      updateReviewsHeight();
      updateReviewsNav();
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        updateReviewsHeight();
        updateReviewsNav();
      });
    }
  }

  /* =========================================================
     REVEAL ON SCROLL (со стаггером)
     ========================================================= */
  var revealSelectors = [
    '.section__head', '.calc-wizard', '.price-table', '.extras',
    '.type-card', '.step', '.trust', '.reviews__meta', '.reviews-filter', '.reviews', '.reviews__nav', '.reviews__portals',
    '.faq__item', '.contacts'
  ];
  var revealEls = $$(revealSelectors.join(','));
  revealEls.forEach(function (el) {
    el.classList.add('reveal');
    if (el.parentElement) {
      var siblings = Array.prototype.slice.call(el.parentElement.children).filter(function (c) {
        return c.classList.contains('reveal');
      });
      var idx = siblings.indexOf(el);
      if (idx > 0) el.style.transitionDelay = Math.min(idx, 5) * 60 + 'ms';
    }
  });

  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* =========================================================
     COUNTERS
     ========================================================= */
  function animateCount(el) {
    var target = parseInt(el.getAttribute('data-count'), 10);
    if (isNaN(target)) return;
    if (reduceMotion) { el.textContent = String(target); return; }
    var start = performance.now(), dur = 900;
    function frame(t) {
      var p = Math.min(1, (t - start) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(target * e));
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  var counters = $$('[data-count]');
  if ('IntersectionObserver' in window && counters.length) {
    var cio = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { animateCount(entry.target); cio.unobserve(entry.target); }
      });
    }, { threshold: 0.6 });
    counters.forEach(function (el) { cio.observe(el); });
  }

  /* =========================================================
     ACTIVE NAV SECTION
     ========================================================= */
  var navLinks = $$('.nav > a[href^="#"]');
  var navTargets = navLinks.map(function (a) {
    return { link: a, section: document.getElementById(a.getAttribute('href').slice(1)) };
  }).filter(function (x) { return x.section; });

  function updateActiveNav() {
    if (!navTargets.length) return;
    var offset = (parseInt(getComputedStyle(document.documentElement).getPropertyValue('--header-h'), 10) || 78) + 80;
    var active = null;
    navTargets.forEach(function (x) {
      if (x.section.getBoundingClientRect().top <= offset) active = x;
    });
    navTargets.forEach(function (x) {
      if (x === active) x.link.setAttribute('aria-current', 'true');
      else x.link.removeAttribute('aria-current');
    });
  }
  window.addEventListener('scroll', updateActiveNav, { passive: true });
  updateActiveNav();
})();
