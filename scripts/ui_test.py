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
time.sleep(25)
dismiss_system()
sh('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1')
for p in ['POST_NOTIFICATIONS', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'RECORD_AUDIO', 'CAMERA']:
    sh('shell', 'pm', 'grant', PKG, f'android.permission.{p}')
sh('logcat', '-c')
sh('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity')
time.sleep(20)
dismiss_system()
shot('launch')
tap(r'^позже$', required=False)
time.sleep(1)
shot('home-empty')

# --- Чат: свайп вправо открывает чат слева
for attempt in range(4):
    swipe(int(W * 0.2), int(H * 0.6), int(W * 0.85), int(H * 0.6), 350, 2)
    if find(r'^Чат$') is not None:
        break
    note(f'chat swipe attempt {attempt + 1} did not open chat')
shot('chat-empty')
field = find(r'Сохрани или спроси', attr=('text', 'hint'))
if field is None:
    field = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
if field is None:
    note('chat input not found')
else:
    a, b, c, d = bounds(field)
    fy = (b + d) // 2
    plus_x = max(10, a - 50)
    tap_xy((a + c) // 2, fy, 2.5)
    shot('chat-keyboard-open')
    f2 = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
    if f2 is not None:
        note(f'input bounds closed={bounds(field)} open={bounds(f2)} screenH={H}')
    for i in range(7):
        if i:
            key(66, 0.4)
        text(f'line {i + 1}')
    time.sleep(1)
    shot('chat-multiline')
    f3 = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
    if f3 is not None:
        note(f'input bounds after 7 lines={bounds(f3)}')
    key(4, 2)
    shot('chat-keyboard-closed')
    f4 = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
    if f4 is not None:
        note(f'input bounds after keyboard closed={bounds(f4)}')
    # очистить поле
    tap_xy((a + c) // 2, bounds(f4)[1] + 30 if f4 is not None else fy, 1.5)
    sh('shell', 'input', 'keycombination', '113', '29')  # Ctrl+A
    time.sleep(0.4)
    key(67, 0.5)
    key(4, 1.5)
    # «+»
    f5 = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
    if f5 is not None:
        a, b, c, d = bounds(f5)
        tap_xy(max(10, a - 50), d - 55, 1.8)  # «+» стоит внизу строки
        shot('chat-plus-sheet')
        if find(r'Фото из галереи') is None:
            note('plus sheet did not open')
        else:
            key(4, 1.2)
    # отправить сообщение — получится карточка
    f6 = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
    if f6 is not None:
        a, b, c, d = bounds(f6)
        tap_xy((a + c) // 2, (b + d) // 2, 2)
        text('Posmotret film Inception')
        time.sleep(0.8)
        f7 = next((n for n in nodes() if n.get('class', '').endswith('EditText')), None)
        if f7 is not None:
            a, b, c, d = bounds(f7)
        tap_xy(c + 60, d - 55, 3)  # кнопка «отправить» справа внизу строки
        shot('chat-sent')
        time.sleep(12)
        key(4, 1)
        shot('chat-after-ai')

# --- Карточка из чата: открыть и выйти
chips = [n for n in nodes() if re.search(r'Inception|Начало|Разбираю|Без названия', n.get('text') or '') and not (n.get('class') or '').endswith('EditText')]
chip = chips[-1] if chips else None  # последний — плашка карточки в ответе Kept, под пузырём
if chip is None:
    note('no card chip in chat after send')
else:
    a, b, c, d = bounds(chip)
    tap_xy((a + c) // 2, (b + d) // 2, 1.5)
    time.sleep(1.5)
    shot('card-from-chat')
    key(4, 2)
    shot('card-from-chat-back')
    if find(r'^Чат$') is None:
        note('after back from card: not in chat')

# --- Главная: пространства, «Все», карточка из списка
swipe(int(W * 0.8), int(H * 0.6), int(W * 0.15), int(H * 0.6), 350)
time.sleep(1)
shot('home-with-card')
for name in ['Галерея', 'Люди', 'Чек']:
    if tap(name, 2, required=False):
        shot(f'space-{name}')
        key(4, 2)
    else:
        swipe(int(W * 0.8), int(H * 0.2), int(W * 0.3), int(H * 0.2), 300, 1)
        if tap(name, 2):
            shot(f'space-{name}')
            key(4, 2)
shot('home-after-spaces')
# Карточка из «Недавнего» на главной
row = find(r'Inception|Начало|Posmotret')
if row is not None:
    a, b, c, d = bounds(row)
    tap_xy((a + c) // 2, (b + d) // 2, 1)
    shot('card-from-home-1s')
    time.sleep(3)
    shot('card-from-home-4s')
    key(4, 2)
    shot('card-from-home-back')
else:
    note('no recent row on home')
if tap(r'^Все$', 2, required=False):
    ns = nodes()
    shot('all-cards')
    # первая строка списка
    row = find(r'Inception|Начало|Разбираю|фильм', ns=ns)
    if row is not None:
        a, b, c, d = bounds(row)
        note(f'list row text bounds={bounds(row)}')
        tap_xy((a + c) // 2, (b + d) // 2, 1)
        shot('card-from-list-1s')
        if find(r'Изменить') is None:
            note('list tap #1 (title) did not open; trying thumbnail area')
            tap_xy(int(W * 0.08), (b + d) // 2 + 10, 1.5)
            if find(r'Изменить') is None:
                note('list tap #2 (thumbnail) did not open either')
        time.sleep(3)
        shot('card-from-list')
        t0 = time.time()
        key(4, 2)
        shot('card-from-list-back')
        if find(r'Все карточки') is None:
            note('back from card closed the list too (or card never opened)')
        if find(r'Все карточки|Inception|Начало') is None:
            note('after back from card in list: list not visible')
        note(f'back response check took {time.time()-t0:.1f}s')
        # долгое нажатие включает выбор
        row = find(r'Inception|Начало|Posmotret')
        if row is not None:
            a, b, c, d = bounds(row)
            swipe((a + c) // 2, (b + d) // 2, (a + c) // 2, (b + d) // 2, 900, 1.5)
            shot('list-long-press')
            if find(r'Выбрано') is None:
                note('long press did not start selection')
            key(4, 1.5)
        # смахивание влево показывает «В архив» и «Удалить»
        row = find(r'Inception|Начало|Posmotret')
        if row is not None:
            a, b, c, d = bounds(row)
            swipe(int(W * 0.8), (b + d) // 2, int(W * 0.35), (b + d) // 2, 300, 1.5)
            shot('list-swipe')
            if find(r'^Удалить$') is None:
                note('swipe did not reveal actions')
            tap_xy(int(W * 0.3), (b + d) // 2, 1)
        # второе открытие и стрелка «назад» в шапке
        row = find(r'Inception|Начало|Разбираю|фильм')
        if row is not None:
            a, b, c, d = bounds(row)
            tap_xy((a + c) // 2, (b + d) // 2, 2.5)
            tap_xy(int(W * 0.07), int(H * 0.06), 2)
            shot('card-back-arrow')
    else:
        note('card row not found in all-cards')
    key(4, 1.5)
    if find(r'^Все$') is None and find(r'Пространства') is None:
        key(4, 1.5)

# Лента справа
swipe(int(W * 0.8), int(H * 0.6), int(W * 0.15), int(H * 0.6), 350)
shot('feed')

if not top_activity_is_kept():
    note('Kept is not in foreground at the end (crash?)')
log = sh('logcat', '-d', '-v', 'time', 'ReactNativeJS:V', 'ReactNative:V', 'AndroidRuntime:E', '*:S')
open(f'{OUT}/logcat.txt', 'w').write(log)
open(f'{OUT}/notes.txt', 'w').write('\n'.join(notes) + '\n')
print('\n'.join(notes))
