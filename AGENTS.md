# Kept — прототип личной памяти (Android)

Expo SDK 58 / React Native 0.88 / TypeScript. Код в `src/`.

## Решения проекта

- **Без Expo Router.** Навигация своя (`src/nav.tsx`: вкладки + стек экранов поверх), чтобы «Поделиться» (expo-share-intent) не конфликтовал с роутингом по deep link.
- **Без EAS.** APK собирает GitHub Actions (`.github/workflows/android.yml`): `expo prebuild` + `gradlew assembleRelease`, публикует релиз `build-N` с `kept.apk`. Ссылка на последнюю сборку: https://github.com/bogdanmari/kept/releases/latest/download/kept.apk
- Ключ Gemini никогда не коммитим. Он берётся из настроек приложения или из секрета репозитория `GEMINI_API_KEY` (переменная `EXPO_PUBLIC_GEMINI_API_KEY` при сборке).
- Папки `android/` и `ios/` генерируются, не правим их руками: нативные настройки только в `app.config.js` и плагинах.

## Проверка на эмуляторе

- `.github/workflows/ui-test.yml` запускается, если в сообщении коммита есть `[ui-test]` (такой коммит не публикует релиз). Собирает APK под x86_64, гоняет `scripts/ui_test.py` на эмуляторе Android и выкладывает скриншоты и `notes.txt` в пре-релиз `ui-test` (не «последний»).
- Скачивать скриншоты через `gh api repos/<owner>/kept/releases/tags/ui-test` (артефакты Actions из песочницы недоступны).

## Устройство

- Папка Kept — главная копия данных, база SQLite — индекс, который из неё собирается (`src/vault/`):
  `Saves/ГГГГ-ММ/«ГГГГ-ММ-ДД ЧЧ-ММ-СС»/` (text.md + вложения), `Cards/<название>.md` (Markdown с разделами `## Основное`, `## <Категория>`,
  `## Напоминания`, `## Оригинал`, `## Служебное`, `## Убранные поля`; незнакомые разделы сохраняются), `Chat/ГГГГ-ММ.md`,
  `Settings/` (categories/<Категория>.md + заводская Основа.md, data-types/, displays/ — словари только для просмотра, fields.json, spaces.json, rules.json, agents/*.md),
  `Backups/` (бэкап перед переносом формата). Значения полей хранятся строгим текстом (`src/values.ts`: форматы, разбор ввода, перенос старых значений).
  Перенос старого формата — `vault/migrate.ts` (meta `data_format`).
  `vault/mirror.ts` дописывает изменения по одному файлу с паузами (таблица `vault_state`), `vault/sync.ts` собирает базу из папки
  и подхватывает правки, сделанные руками; битые файлы не роняют приложение. Формат — `vault/format.ts` (чистые функции).
  Без подключённых «Документов» папка Kept живёт внутри приложения.
- Схема базы одна (`src/db/index.ts`, SCHEMA_VERSION): при другой версии база создаётся заново. Миграций нет.
- Тестовые данные: долгое нажатие на «Версия» в настройках добавляет 300 карточек (`src/dev.ts`).
- Слой 1, оригиналы: `src/originals.ts` (файлы во внутренней `Kept/Saves/…` + таблица `originals`).
- Слой 2, карточки: `src/cards.ts`. Карточка = ответ ИИ → дополнения из внешних баз (`enrichments`) → правки человека (`corrections`, всегда побеждают). Таблица `cards` — пересобираемый кэш.
- Слой 3, навыки: `src/ai/skill.ts` (промпт + JSON-схема + примеры), провайдер `src/ai/provider.ts`, адаптер `src/ai/gemini.ts`. Очередь: `src/pipeline.ts`.
- Слой 4, представления: JSON-настройки `src/views/configs.ts` + движок `src/views/engine.ts`; ИИ не пишет код интерфейса.
- Журнал ошибок: таблица `logs`, экран `JournalScreen`, `ErrorBoundary`.

## Команды

```bash
EXPO_OFFLINE=1 npx expo install <package>   # версии под SDK (api.expo.dev может быть недоступен)
npx tsc --noEmit                            # проверка типов (её же гоняет CI)
EXPO_OFFLINE=1 npx expo export --platform android   # проверка, что бандл собирается
```
