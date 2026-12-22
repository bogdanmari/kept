#!/usr/bin/env python3
"""Прогон Kept на эмуляторе в CI: нажимает по экранам и сохраняет скриншоты в ui-shots/.
Не тест с «прошёл/упал», а запись того, что видно, — чтобы проверить чат, клавиатуру,
карточки и пространства до того, как сборка попадёт на телефон."""
import os, re, subprocess, time, xml.etree.ElementTree as ET

PKG = 'app.kept.proto'
OUT = 'ui-shots'
os.makedirs(OUT, exist_ok=True)
step = [0]
notes = []


def sh(*a, check=False):
    r = subprocess.run(['adb', *a], capture_output=True, text=True)
    if check and r.returncode:
        raise RuntimeError(r.stderr)
    return r.stdout


def put(path, text):
    """Записывает файл на устройство целиком (правки с кириллицей в sed на Android не срабатывают)."""
    subprocess.run(['adb', 'shell', f'cat > {q(path)}'], input=text, text=True, capture_output=True)


def edit(path, fn):
    put(path, fn(cat(path)))


def open_all():
    """Главная листается: «Показать все» в конце недавних."""
    for _ in range(5):
        if find(r'^Показать все$') is not None:
            return tap(r'^Показать все$', 2, required=False)
        swipe(W // 2, int(H * 0.8), W // 2, int(H * 0.3), 300, 0.8)
    return tap(r'^Все$', 2, required=False)


def shot(name):
    dismiss_system()
    step[0] += 1
    try:
        ns = nodes()
        texts = [n.get('text') or n.get('content-desc') for n in ns if (n.get('text') or n.get('content-desc'))]
        print(f'  [{name}] nodes={len(ns)} texts={texts[:25]}', flush=True)
    except Exception as e:  # noqa
        print('  dump error', e, flush=True)
    path = f'{OUT}/{step[0]:02d}-{name}.png'
    if name in ('all-cards', 'card-from-list-1s'):
        sh('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
        open(f'{OUT}/{step[0]:02d}-{name}.xml', 'w').write(sh('shell', 'cat', '/sdcard/ui.xml'))
    with open(path, 'wb') as f:
        f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)
    print('shot', path, flush=True)


def note(s):
    print('NOTE', s, flush=True)
    notes.append(s)


def nodes():
    for _ in range(3):
        sh('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
        x = sh('shell', 'cat', '/sdcard/ui.xml')
        if '<hierarchy' in x:
            return list(ET.fromstring(x[x.index('<hierarchy'):]).iter('node'))
        time.sleep(1)
    note('uiautomator dump failed (UI busy?)')
    return []


def bounds(n):
    a, b, c, d = map(int, re.findall(r'\d+', n.get('bounds')))
    return a, b, c, d


def find_all(pattern):
    rx = re.compile(pattern, re.I)
    return [n for n in nodes() if rx.search(n.get('text') or '') or rx.search(n.get('content-desc') or '')]


def tap_any(pattern, check, wait=1.5):
    """Совпадений несколько (экран под оверлеем тоже в дереве): жмём по очереди, пока не появится check."""
    hits = find_all(pattern)
    for n in reversed(hits):
        a, b, c, d = bounds(n)
        tap_xy((a + c) // 2, (b + d) // 2, wait)
        if find(check) is not None:
            return True
    note(f'tap_any {pattern}: {len(hits)} hits {[bounds(n) for n in hits]}, {check} not shown')
    return False


def find(pattern, attr=('text', 'content-desc'), ns=None):
    # Берём последнее совпадение: экран, открытый поверх, идёт в дереве позже того, что под ним
    rx = re.compile(pattern, re.I)
    hit = None
    for n in ns if ns is not None else nodes():
        for k in attr:
            if rx.search(n.get(k) or ''):
                hit = n
                break
    return hit


def dismiss_system():
    """Эмулятор в CI иногда показывает «… isn't responding» про чужие приложения — закрываем."""
    for _ in range(3):
        ns = nodes()
        if not any("isn't responding" in (n.get('text') or '') for n in ns):
            return
        w = find(r'^(Wait|Close app)$', ns=ns)
        if w is None:
            return
        a, b, c, d = bounds(w)
        sh('shell', 'input', 'tap', str((a + c) // 2), str((b + d) // 2))
        time.sleep(1.5)


def tap_xy(x, y, wait=1.2):
    sh('shell', 'input', 'tap', str(x), str(y))
    time.sleep(wait)


def tap(pattern, wait=1.5, required=True):
    n = find(pattern)
    if n is None:
        if required:
            note(f'not found: {pattern}')
        return False
    a, b, c, d = bounds(n)
    tap_xy((a + c) // 2, (b + d) // 2, wait)
    return True


def key(code, wait=1.0):
    sh('shell', 'input', 'keyevent', str(code))
    time.sleep(wait)


def text(s):
    sh('shell', 'input', 'text', s.replace(' ', '%s'))
    time.sleep(0.6)


def size():
    m = re.search(r'(\d+)x(\d+)', sh('shell', 'wm', 'size'))
    return int(m.group(1)), int(m.group(2))


def swipe(x1, y1, x2, y2, ms=250, wait=1.5):
    sh('shell', 'input', 'swipe', str(x1), str(y1), str(x2), str(y2), str(ms))
    time.sleep(wait)


def top_activity_is_kept():
    return PKG in sh('shell', 'dumpsys', 'activity', 'activities').split('mResumedActivity')[-1][:300]


W, H = size()


def epoch():
    return float(sh('shell', 'date', '+%s.%N').strip() or 0)


def log_lines(pattern):
    out = sh('logcat', '-d', '-v', 'epoch', 'ReactNativeJS:V', '*:S')
    return [l for l in out.splitlines() if pattern in l]


def q(path):
    return "'" + path.replace("'", "'\\''") + "'"


def ls(path):
    return [x for x in sh('shell', f'ls -1 {q(path)}').splitlines() if x and 'No such file' not in x]


def cat(path):
    return sh('shell', f'cat {q(path)}')


def back_home():
    # Узлы главной видны и под открытыми экранами, поэтому смотрим на заголовки экранов поверх
    for _ in range(5):
        if find(r'^(Все карточки|Настройки|Журнал|Оформление|Данные|Недавнее ·.*)$') is None and find(r'Файл повреждён|Открыть как текст') is None:
            return
        key(4, 1.2)


def scroll_to(pattern, tries=6):
    for _ in range(tries):
        if find(pattern) is not None:
            return True
        swipe(W // 2, int(H * 0.75), W // 2, int(H * 0.3), 300, 1.2)
    return find(pattern) is not None


def tap_card_timed(label):
    """Нажать на строку карточки и замерить по журналу, через сколько открылся экран карточки."""
    row = find(r'^(Заметка|Сакартвело|Купить|Сёгун|Дюна|Мастер) ')
    if row is None:
        note(f'{label}: no card row to tap')
        return
    a, b, c, d = bounds(row)
    before = len(log_lines('[card] open'))
    t0 = epoch()
    tap_xy((a + c) // 2, (b + d) // 2, 0.2)
    lat = None
    for _ in range(40):
        lines = log_lines('[card] open')
        if len(lines) > before:
            try:
                lat = float(lines[-1].split()[0]) - t0
            except Exception:  # noqa
                lat = -1
            break
        time.sleep(0.25)
    note(f'{label}: card opened after {lat if lat is None else round(lat, 2)}s (tap -> [card] open)')
    time.sleep(1)
    key(4, 1.2)


time.sleep(25)
dismiss_system()
sh('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1')
sh('shell', 'mkdir', '-p', '/sdcard/Documents')
for p in ['POST_NOTIFICATIONS', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'RECORD_AUDIO', 'CAMERA']:
    sh('shell', 'pm', 'grant', PKG, f'android.permission.{p}')
sh('logcat', '-c')
sh('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
time.sleep(20)
dismiss_system()
shot('launch')
if not top_activity_is_kept():
    note('Kept is not in foreground after launch')
    open(f'{OUT}/logcat-all.txt', 'w').write(sh('logcat', '-d', '-b', 'all', '-v', 'time')[-400000:])
    open(f'{OUT}/notes.txt', 'w').write('\n'.join(notes) + '\n')
    raise SystemExit(0)

# --- Папка: «Разрешить» → системный выбор папки → «Использовать эту папку» → «Разрешить»
if tap(r'^Разрешить$', 3, required=False):
    shot('picker')
    for pat in [r'USE THIS FOLDER|Использовать эту папку', r'^ALLOW$|^Разрешить$']:
        if not tap(pat, 3, required=False):
            note(f'picker: not found {pat}')
        shot('picker-step')
    time.sleep(4)
else:
    note('folder alert not shown')
shot('home-after-folder')
note(f'Kept folder after connect: {ls("/sdcard/Documents/Kept")}')
time.sleep(8)
note(f'Settings after 8s: {ls("/sdcard/Documents/Kept/Settings")} agents: {ls("/sdcard/Documents/Kept/Settings/agents")}')

# --- 300 тестовых карточек: долгое нажатие на «Версия» в настройках
tap(r'^gear$', 2)
shot('settings')
if scroll_to(r'^Версия$'):
    v = find(r'^Версия$')
    a, b, c, d = bounds(v)
    swipe((a + c) // 2, (b + d) // 2, (a + c) // 2, (b + d) // 2, 2000, 1.5)
    shot('test-data-alert')
    t_gen = epoch()
    # «Старый формат»: 300 карточек со значениями как в старых сборках и кривыми, потом перенос в новый формат
    if not tap(r'^(Старый формат|СТАРЫЙ ФОРМАТ)$', 2):
        note('test data alert not shown')
    for _ in range(60):
        if log_lines('[vault] migrate'):
            break
        time.sleep(2)
    note(f'migrate: {log_lines("[vault] migrate")[-1:]} after {epoch() - t_gen:.0f}s')
    # Перенос старой папки (маленькая тестовая папка): что получилось в файлах
    for _ in range(15):
        if log_lines('[vault] old-folder Settings/categories.json'):
            break
        time.sleep(2)
    note('old folder conversion:\n' + '\n'.join(l.split('[vault] ', 1)[-1] for l in log_lines('[vault] old-folder')))
    shot('test-data-added')
else:
    note('version line not found in settings')
back_home()
shot('home-300')

# --- Пока Kept пишет файлы в папку, интерфейс должен отвечать
counts = []
for i in range(6):
    tap_card_timed(f'during mirror #{i + 1}')
    counts.append(len(ls('/sdcard/Documents/Kept/Cards')))
note(f'card files while tapping: {counts}')
if open_all():
    for i in range(3):
        swipe(W // 2, int(H * 0.8), W // 2, int(H * 0.25), 150, 0.6)
    shot('all-cards-scrolled')
    tap_card_timed('from list during mirror')
    key(4, 1.5)
back_home()

# Ждём, пока всё запишется
t0 = time.time()
last = -1
for _ in range(60):
    n = len(ls('/sdcard/Documents/Kept/Cards'))
    if n == last and n >= 300:
        break
    last = n
    time.sleep(5)
saves = sum(len(ls(f'/sdcard/Documents/Kept/Saves/{m}')) for m in ls('/sdcard/Documents/Kept/Saves'))
note(f'mirror done: cards={len(ls("/sdcard/Documents/Kept/Cards"))} saves={saves} chat={ls("/sdcard/Documents/Kept/Chat")} waited={time.time()-t0:.0f}s')
tap_card_timed('after mirror')
cards = ls('/sdcard/Documents/Kept/Cards')
_sak = sorted((c for c in cards if re.match(r'^Сакартвело \d+\.md$', c)), key=lambda c: int(re.findall(r'\d+', c)[0]))
sample = _sak[-1] if _sak else (cards[0] if cards else None)
if sample:
    body = cat(f'/sdcard/Documents/Kept/Cards/{sample}')
    open(f'{OUT}/sample-card.md', 'w').write(body)
    note(f'sample card {sample}:\n' + body[:900])
m0 = (ls('/sdcard/Documents/Kept/Saves') or [''])[0]
s0 = (ls(f'/sdcard/Documents/Kept/Saves/{m0}') or [''])[0]
if s0:
    note(f'sample save {m0}/{s0}: {ls(f"/sdcard/Documents/Kept/Saves/{m0}/{s0}")}\n' + cat(f'/sdcard/Documents/Kept/Saves/{m0}/{s0}/text.md')[:400])
chat = ls('/sdcard/Documents/Kept/Chat')
if chat:
    note('chat file head:\n' + cat(f'/sdcard/Documents/Kept/Chat/{chat[-1]}')[:700])
K = '/sdcard/Documents/Kept'
film = next((c for c in cards if c.startswith(('Сёгун', 'Дюна', 'Интерстеллар'))), None)
if film:
    note(f'film card {film}:\n' + cat(f'{K}/Cards/{film}')[:900])
note(f'Settings: {ls(K + "/Settings")}')
note(f'categories: {ls(K + "/Settings/categories")}')
note('Место.md:\n' + cat(K + '/Settings/categories/Место.md')[:700])
note('Основа.md:\n' + cat(K + '/Settings/categories/Основа.md')[:300])
note(f'data-types: {len(ls(K + "/Settings/data-types"))} displays: {len(ls(K + "/Settings/displays"))}')
note('Деньги.md:\n' + cat(K + '/Settings/data-types/Деньги.md')[:500])
note(f'Backups: {ls(K + "/Backups")}')
note('parser.md head:\n' + cat('/sdcard/Documents/Kept/Settings/agents/parser.md')[:200])

# --- Правки в папке руками: карточка, испорченная карточка, удалённый агент, битые настройки, чужие файлы, Import, удалённый чат
target = next((c for c in cards if c.startswith('Заметка')), None)
if target:
    sh('shell', f"sed -i '1s/^# .*/# Переименована руками/' {q(K + '/Cards/' + target)}")
    note(f'hand-edited {target}')
broken = next((c for c in cards if c != target and c.startswith(('Дюна', 'Сёгун', 'Мастер'))), None)
if broken:
    sh('shell', f"printf 'просто текст без шапки' > {q(K + '/Cards/' + broken)}")
    note(f'broke card file {broken}')
sh('shell', 'rm', f'{K}/Settings/agents/librarian.md')
sh('shell', f"echo '{{ broken json' > {K}/Settings/rules.json")
sh('shell', f"echo '{{ old json' > {K}/Settings/categories.json")
# Значение не по формату, правка категории, битая категория, правка заводской «Основы», старая карточка
if sample:
    edit(K + '/Cards/' + sample, lambda t: re.sub(r'(?m)^- Моя оценка:.*$', '- Моя оценка: 12 из 10', t))
    note(f'value edited in {sample}')
edit(K + '/Settings/categories/Место.md', lambda t: t.replace('## Поля\n', '## Поля\n- Заметки гостя: Абзац\n'))
edit(K + '/Settings/categories/Книга.md', lambda t: re.sub(r'(?m)^- Автор:.*$', '- Автор: Непонятный вид', t))
note('Место.md edited:\n' + cat(K + '/Settings/categories/Место.md')[200:420])
sh('shell', f"echo '- Лишнее: Абзац' >> {q(K + '/Settings/categories/Основа.md')}")
sh('shell', f"echo 'правка' >> {q(K + '/Settings/displays/Звёзды.md')}")
OLD = '---\nid: 01OLDCARD00000000000000000\ntitle: Старая карточка\ntype: film\ncategory: Фильм\nsummary: Из старой папки\ndate_start: 2026-05-12\nwith_whom: Аня, Гоча\nplace_name: Кинотеатр Амирани\ntags: [\"кино\"]\nfields:\n  year: 1999\n  my_rating: 80\n  length: 135\ncreated: 2026-05-01T10:00:00.000Z\nupdated: 2026-05-01T10:00:00.000Z\n---\n\n# Старая карточка\n'
sh('shell', f"printf '{OLD}' > {q(K + '/Cards/Старая карточка.md')}")
sh('shell', f"echo 'чужой' > {K}/random.txt")
sh('shell', f"echo 'чужой' > {K}/Saves/junk.txt")
note(f'Import dir before: {ls(K + "/Import")}')
sh('shell', 'mkdir', '-p', f'{K}/Import')
sh('shell', f"printf 'Купить лампочки и батарейки для пульта' > {q(K + '/Import/из импорта.txt')}")
chat_files = ls(K + '/Chat')
if chat_files:
    sh('shell', 'rm', f'{K}/Chat/{chat_files[-1]}')
    note(f'deleted chat file {chat_files[-1]}')
sh('shell', 'am', 'force-stop', PKG)
time.sleep(2)
sh('shell', 'logcat', '-c')
sh('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
time.sleep(20)
dismiss_system()
shot('home-carousel')
ns = nodes()
titles = [n.get('text') for n in ns if re.search(r'восстановлен|сброшены|Чужие файлы|Чужой файл|Импорт', n.get('text') or '')]
note(f'warning cards visible: {titles}')
for i in range(4):
    swipe(int(W * 0.85), int(H * 0.25), int(W * 0.15), int(H * 0.25), 300, 1.2)
    shot(f'carousel-{i + 2}')
    titles += [n.get('text') for n in nodes() if re.search(r'восстановлен|сброшены', n.get('text') or '')]
note(f'all warning titles: {sorted(set(titles))}')
time.sleep(3)
note(f'after scan: agents={ls(K + "/Settings/agents")} Import={ls(K + "/Import")} root={ls(K)}')
note('rules.json now:\n' + cat(K + '/Settings/rules.json')[:200])
note(f'categories now: {ls(K + "/Settings/categories")} root Settings: {ls(K + "/Settings")}')
note('Место.md now:\n' + cat(K + '/Settings/categories/Место.md')[:500])
note('Книга.md now:\n' + cat(K + '/Settings/categories/Книга.md')[:400])
note('Основа.md now:\n' + cat(K + '/Settings/categories/Основа.md')[-200:])
note('Звёзды.md now:\n' + cat(K + '/Settings/displays/Звёзды.md')[-120:])
if sample:
    note(f'{sample} now:\n' + cat(K + '/Cards/' + sample)[:700])
note(f'renamed file present: {[c for c in ls(K + "/Cards") if c.startswith("Переименована")]}; old present: {target in ls(K + "/Cards")}')
# Чужие файлы → «Импортировать»
for i in range(6):
    if find(r'^Импортировать$') is not None:
        break
    swipe(int(W * 0.15), int(H * 0.25), int(W * 0.85), int(H * 0.25), 300, 1.0)
if tap(r'^Импортировать$', 8, required=False):
    shot('after-import-foreign')
    note(f'after import: root={ls(K)} Saves={ls(K + "/Saves")} Import={ls(K + "/Import")}')
    time.sleep(8)
    old = [c for c in ls(K + '/Cards') if c.startswith('Старая')]
    note(f'old card files: {old}')
    for c in old:
        note(f'{c}:\n' + cat(K + '/Cards/' + c)[:900])
else:
    note('no Импортировать button')
back_home()

# Новая карточка: значение не по формату, правка поля тапом, напоминание, меню ⋯, внешний ИИ
if sample and open_all():
    t = sample[:-3]
    if scroll_to('^' + re.escape(t) + '$', 14):
        tap('^' + re.escape(t) + '$', 2)
        shot('card-new')
        note(f'unclear mark visible: {find("не понял") is not None}; Заметки гостя visible: {find("Заметки гостя") is not None}')
        swipe(W // 2, int(H * 0.75), W // 2, int(H * 0.35), 300, 1.0)
        shot('card-new-scrolled')
        if find(r'^Цена$') is None:
            swipe(W // 2, int(H * 0.4), W // 2, int(H * 0.65), 300, 1.0)
        if find(r'^Цена$') is not None and tap_any(r'^Цена$', r'^Готово$'):
            shot('field-sheet')
            sh('shell', 'input', 'keyevent', '123')
            for _ in range(20):
                sh('shell', 'input', 'keyevent', '67')
            text('6490 RUB')
            time.sleep(1)
            shot('field-sheet-typed')
            note(f'parsed hint: {[n.get("text") for n in nodes() if "понял" in (n.get("text") or "").lower()]}')
            tap(r'^Готово$', 1.5, required=False)
            key(4, 0.8) if find(r'^Готово$') is not None else None
        else:
            note('Цена row not found')
        if scroll_to(r'^Напомнить$', 4) and tap(r'^Напомнить$', 2, required=False):
            shot('reminder-date')
            tap(r'^(OK|ОК)$', 1.5, required=False)
            shot('reminder-time')
            tap(r'^(OK|ОК)$', 2, required=False)
            note(f'reminder chips: {[n.get("text") for n in nodes() if re.match(r"^(Сегодня|Завтра|Вчера|Пн|Вт|Ср|Чт|Пт|Сб|Вс|\d+ )", n.get("text") or "")]}')
            shot('reminder-added')
        else:
            note('Напомнить not found')
        swipe(W // 2, int(H * 0.8), W // 2, int(H * 0.25), 300, 1.0)
        shot('card-bottom')
        note(f'bottom texts: {[n.get("text") for n in nodes() if n.get("text")][:40]}')
        for _ in range(3):
            swipe(W // 2, int(H * 0.3), W // 2, int(H * 0.85), 250, 0.6)
        if tap(r'^Ещё$', 1.5, required=False):
            shot('card-menu')
            if tap(r'^Спросить внешний ИИ$', 1.5, required=False):
                shot('external-ai')
                key(4, 1.0)
            else:
                key(4, 1.0)
        else:
            note('more button not found')
        # «Настроить карточку»: вид поля, новое поле, смена типа
        if tap(r'^Ещё$', 1.5, required=False) and tap(r'^Настроить карточку$', 2, required=False):
            shot('setup')
            if tap_any(r'^Моя оценка$', r'^Как показывать|^Тип данных$'):
                shot('setup-field')
                tap(r'^Из десяти$', 1.0, required=False)
                key(4, 1.0)
            if tap(r'^Поле$', 1.5, required=False):
                text('Parkovka')
                time.sleep(1)
                tap(r'^Да/нет$', 1.0, required=False)
                shot('setup-new-field')
                tap(r'^Галочка$', 1.5, required=False)
            if tap_any(r'^Кухня$', r'^Тип данных$'):
                tap(r'^Тип данных$', 1.5, required=False)
                shot('setup-type-change')
                tap(r'^Текст$', 2, required=False)
                shot('setup-converted')
                note(f'toast: {[n.get("text") for n in nodes() if "теперь" in (n.get("text") or "")]}')
            shot('setup-after')
            key(4, 1.2)
            time.sleep(3)
            note('Место.md after setup:\n' + cat(K + '/Settings/categories/Место.md')[200:520])
            shot('card-after-setup')
        time.sleep(2)
        note(f'{sample} after edits:\n' + cat(K + '/Cards/' + sample)[:900])
        key(4, 1.2)
    key(4, 1.2)
back_home()

# Испорченная карточка: «не разобрана» с «Обновить»
if broken and open_all():
    title = broken[:-3]
    if scroll_to('^' + re.escape(title) + '$', 14):
        tap('^' + re.escape(title) + '$', 2)
        shot('broken-card')
        if find(r'^Обновить$') is None:
            note('broken card: no Обновить button')
        key(4, 1.2)
    else:
        note('broken card not found in list')
    # Корзина: долгое нажатие на строку → «Удалить»
    row = find(r'^(Заметка|Сакартвело|Купить|Сёгун|Дюна|Мастер) ')
    if row is not None:
        a, b, c, d = bounds(row)
        swipe((a + c) // 2, (b + d) // 2, (a + c) // 2, (b + d) // 2, 900, 1.2)
        shot('selection')
        tap(r'^Удалить$', 1.0, required=False)
        shot('moved-to-trash')
    key(4, 1.2)
back_home()

# --- Бэкап: собрать архив и открыть «Поделиться»
tap(r'^gear$', 2)
if scroll_to(r'^Сохранить бэкап$'):
    tb = time.time()
    tap(r'^Сохранить бэкап$', 1)
    for _ in range(60):
        time.sleep(2)
        if not top_activity_is_kept() or find(r'^Сохранить бэкап$') is not None and find(r'Собираю архив') is None:
            break
    note(f'backup: share sheet after ~{time.time() - tb:.0f}s, kept on top={top_activity_is_kept()}')
    shot('backup-share')
    key(4, 1.5)
else:
    note('backup line not found')
back_home()

# --- Пересборка из папки
tap(r'^gear$', 2)
if not scroll_to(r'Собрать заново из папки'):
    note('rebuild line not found in settings')
else:
    tap(r'Собрать заново из папки', 2)
    tap(r'^Собрать$', 0.5)
    tr = time.time()
    for _ in range(60):
        time.sleep(2)
        if find(r'Готово: карточек|^Собрать заново из папки$') is not None:
            break
    note(f'rebuild took ~{time.time() - tr:.0f}s')
    shot('rebuild-done')
back_home()
time.sleep(2)
note(f'after rebuild: cards files={len(ls(K + "/Cards"))} Kept={ls(K)}')
shot('home-after-rebuild')

# Лента справа
swipe(int(W * 0.8), int(H * 0.6), int(W * 0.15), int(H * 0.6), 350)
shot('feed')

if not top_activity_is_kept():
    note('Kept is not in foreground at the end (crash?)')
for l in log_lines('[vault]'):
    note(l[-160:])
log = sh('logcat', '-d', '-v', 'time', 'ReactNativeJS:V', 'ReactNative:V', 'AndroidRuntime:E', '*:S')
open(f'{OUT}/logcat.txt', 'w').write(log)
open(f'{OUT}/notes.txt', 'w').write('\n'.join(notes) + '\n')
print('\n'.join(notes))
