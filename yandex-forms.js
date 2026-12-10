'use strict';

/*
 * Отдельный модуль интеграции с API Яндекс Форм.
 *
 * Безопасный режим-заглушка:
 *  - токены и endpoint читаются ТОЛЬКО из переменных окружения сервера;
 *  - во фронтенд секреты не передаются;
 *  - пока реальная отправка не реализована, модуль НИКОГДА не подтверждает
 *    приём заявки, чтобы сервер не сообщил пользователю ложный успех.
 */

const NOT_CONFIGURED_CODE = 'YANDEX_FORMS_NOT_CONFIGURED';
const STUB_CODE = 'YANDEX_FORMS_STUB';

// Переключить в true только после реализации реального запроса к API Яндекс Форм.
const IMPLEMENTED = false;

class NotConfiguredError extends Error {
  constructor() {
    super('Yandex Forms integration is not configured');
    this.name = 'NotConfiguredError';
    this.code = NOT_CONFIGURED_CODE;
  }
}

function getConfig() {
  return {
    endpoint: String(process.env.YANDEX_FORMS_ENDPOINT || '').trim(),
    token: String(process.env.YANDEX_FORMS_TOKEN || '').trim()
  };
}

function isConfigured() {
  const config = getConfig();
  return Boolean(config.endpoint && config.token);
}

async function submitLead(lead) {
  const config = getConfig();

  if (!config.endpoint || !config.token) {
    throw new NotConfiguredError();
  }

  if (!IMPLEMENTED) {
    // Заглушка: конфигурация есть, но реальный вызов API ещё не реализован.
    const err = new Error('Yandex Forms integration is in safe stub mode');
    err.code = STUB_CODE;
    throw err;
  }

  // TODO: реальная отправка в API Яндекс Форм.
  // Токен берётся из config.token (env), НЕ хардкодится.
  // Реализовать отправку заявки `lead` и проверку ответа API.
  const err = new Error('Yandex Forms integration is not implemented');
  err.code = STUB_CODE;
  throw err;
}

module.exports = {
  submitLead,
  isConfigured,
  NotConfiguredError,
  NOT_CONFIGURED_CODE,
  STUB_CODE
};
