# Downloads the CC0 field recordings (freesound's public previews, no login) and checks each one's licence page.
#   python3 tools/audio/fetch_recordings.py
# The ids are in recordings.json; public/assets/CREDITS.md says what each became. Then run sounds.py and music.py.
import json, os, re, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.expanduser('~/.cache/gravity-kart-assets/fx/raw')


def get(url):
    for attempt in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60)
        except Exception:
            time.sleep(15 + 15 * attempt)
    raise SystemExit(f'cannot fetch {url}')


os.makedirs(OUT, exist_ok=True)
for sid in json.load(open(f'{HERE}/recordings.json')):
    page = get(f'https://freesound.org/s/{sid}/')
    html = page.read().decode()
    assert 'publicdomain/zero/1.0' in html, f'{sid} is not CC0'
    path = f'{OUT}/{sid}.mp3'
    if not os.path.exists(path):
        preview = re.search(r'https://cdn\.freesound\.org/previews/\d+/%s_\d+-[hl]q\.(?:mp3|ogg)' % sid, html)[0]
        data = get(re.sub(r'-[hl]q\.\w+$', '-hq.mp3', preview)).read()
        open(path, 'wb').write(data)
    print(sid, 'CC0', page.geturl(), flush=True)
    time.sleep(3)
