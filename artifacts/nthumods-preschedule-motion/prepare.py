"""Prepare project branding and a source-checked 115-2 pre-scheduling scene.

The courses and selection dates below were read from the public NTHUMods API on
2026-12-21. Run with --verify-live to re-read them and stop if anything moved.
"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools import subset
import json
import re
import shutil
import sys
import urllib.parse
import urllib.request

folder = Path(__file__).resolve().parent
repo = folder.parents[1]
assets = folder / 'assets'
assets.mkdir(exist_ok=True)
shutil.copyfile(repo / 'apps/web/public/fonts/InterVariable.woff2', assets / 'InterVariable.woff2')
logo = (repo / 'apps/web/src/components/Branding/FullLogo.tsx').read_text(encoding='utf-8')
(assets / 'wordmark.json').write_text(json.dumps(re.search(r'\bd="([^"]+)"', logo).group(1)), encoding='utf-8')
shutil.copyfile(folder.parent / 'nthumods-motion/assets/NotoSansTC-license.txt', assets / 'NotoSansTC-license.txt')

SEMESTER = '11520'
API = 'https://api.nthumods.com'
SNAPSHOT_DATE = '2026-12-21'

# key: (raw_id, name, teacher, times, venue, credits, label on the timetable block)
COURSES = {
    'ds': ('11520EE  241000', '資料結構', '黃錫瑜', 'W3W4F4', '台達217', 3, '資料結構'),
    'ds_other': ('11520EECS204000', '資料結構', '陳宜欣', 'M3M4W2MaMb', '台達107', 3, '資料結構'),
    'calc': ('11520MATH102002', '微積分Ａ二', '李華倫', 'T1T2F1F2', '台達109', 4, '微積分Ａ二'),
    'ca': ('11520CS  410001', '計算機結構', '王廷基', 'T3T4R3', '台達108', 3, '計算機結構'),
    'dm': ('11520EE  206000', '離散數學', '翁詠祿', 'M1M2R1R2', '台達215', 3, '離散數學'),
    'psy': ('11520GEC 120305', '探索心智與行為：當代心理學', '詹雨臻', 'W7W8W9', '旺宏懷樸', 3, '當代心理學'),
    'pe': ('11520PE  206015', '羽球初學', '林國威', 'M5M6', '校友體育館', 0, '羽球初學'),
    'prob_clash': ('11520CS  333201', '機率', '高榮駿', 'W3W4F3F4', '台達109', 3, '機率'),
    'prob_fit': ('11520EE  306001', '機率', '謝欣霖', 'T5T6R5R6', '炯朗105', 3, '機率'),
}
# (phase, start, end) for 115-2, from the academic calendar feed.
PERIODS = [('round-1', '2026-12-28', '2026-12-30'), ('round-2', '2027-01-11', '2027-01-13'),
           ('round-3', '2027-01-19', '2027-01-21'), ('add-drop', '2027-02-12', '2027-03-01')]

DAYS, ROWS = 'MTWRF', '1234n56789'


def cells(times):
    """'W3W4F4' -> [[2, 2], [2, 3], [4, 3]] as [column, row] on a Mon-Fri, period 1-9 grid."""
    pairs = re.findall(r'([MTWRFS])([1-9nabcd])', times)
    assert ''.join(a + b for a, b in pairs) == times, times
    return [[DAYS.index(d), ROWS.index(s)] for d, s in pairs if d in DAYS and s in ROWS]


def get(path, **query):
    request = urllib.request.Request(f'{API}{path}?{urllib.parse.urlencode(query)}', headers={'User-Agent': 'nthumods-motion'})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


if '--verify-live' in sys.argv:
    for key, (raw_id, name, teacher, times, _venue, credits, _label) in COURSES.items():
        hits = get('/search', q=name, limit=50, filters=f'semester:{SEMESTER}')['data']['hits']
        live = next((h for h in hits if h['raw_id'] == raw_id), None)
        assert live, f'{raw_id} is no longer offered'
        assert live['name_zh'] == name and live['teacher_zh'] == [teacher] and live['times'] == [times] and live['credits'] == credits, (key, live)
    listed = [h['raw_id'] for h in get('/search', q='資料結構', limit=50, filters=f'semester:{SEMESTER}')['data']['hits']]
    assert sorted(listed) == sorted([COURSES['ds'][0], COURSES['ds_other'][0]]), listed
    calendar = get('/acacalendar', start='2026-12-01', end='2027-03-15')
    live_periods = sorted((e['courseSelectionPeriod']['phase'], e['courseSelectionPeriod']['startDate'], e['courseSelectionPeriod']['endDate'])
                          for e in calendar if e.get('courseSelectionPeriod') and e['courseSelectionPeriod']['semester'] == SEMESTER
                          and e['courseSelectionPeriod']['phase'] in {p[0] for p in PERIODS})
    assert live_periods == sorted(PERIODS), live_periods
    print('Live data still matches the snapshot')

dictionary = json.loads((repo / 'apps/web/src/dictionaries/zh.json').read_text(encoding='utf-8'))
phases = dictionary['course']['selection_period']['phases']
courses = {key: {'raw_id': raw_id, 'name': name, 'teacher': teacher, 'times': times, 'venue': venue, 'credits': credits, 'label': label, 'cells': cells(times)}
           for key, (raw_id, name, teacher, times, venue, credits, label) in COURSES.items()}


def overlap(a, b):
    return [c for c in courses[a]['cells'] if c in courses[b]['cells']]


timetable = ['ds', 'calc', 'ca', 'dm', 'psy', 'pe']
# The story depends on these facts, so stop if a schedule change breaks them.
for i, a in enumerate(timetable):
    for b in timetable[i+1:]:
        assert not overlap(a, b), (a, b)
assert overlap('prob_clash', 'ds') == [[2, 2], [2, 3], [4, 3]], overlap('prob_clash', 'ds')
assert all(not overlap('prob_fit', key) for key in timetable)
assert all(not overlap('prob_clash', key) for key in timetable if key != 'ds')
total = sum(courses[key]['credits'] for key in timetable + ['prob_fit'])
assert total == 19, total

demo = {
    'semester': SEMESTER,
    'semesterLabel': f'{SEMESTER[:3]}-{SEMESTER[3]}',
    'illustrative': True,
    'description': 'Real 115-2 courses and selection dates. The student and the timetable are illustrative.',
    'snapshot': SNAPSHOT_DATE,
    'source': f'{API}/search and {API}/acacalendar',
    'courses': courses,
    'searchQuery': '資料結構',
    'searchResults': ['ds', 'ds_other'],
    'queue': ['ds', 'calc', 'ca', 'dm'],
    'later': ['psy', 'pe'],
    'clash': {'add': 'prob_clash', 'with': 'ds', 'swap': 'prob_fit', 'cells': overlap('prob_clash', 'ds')},
    'totalCredits': total,
    'periods': [{'phase': phase, 'label': phases[phase], 'start': start, 'end': end,
                 'date': f'{int(start[5:7])}/{int(start[8:10])}'} for phase, start, end in PERIODS],
    'labels': {
        'conflict': dictionary['timetable']['conflict'],
        'conflict_with': dictionary['timetable']['conflict_with'],
        'credit_count': dictionary['timetable']['credit_count'],
        'semester_suffix': dictionary['timetable']['semester_suffix'],
    },
    'route': '/zh/courses',
}
(assets / 'demo.json').write_text(json.dumps(demo, ensure_ascii=False, indent=2), encoding='utf-8')
copy = (folder / 'motion.js').read_text(encoding='utf-8') + (folder / 'index.html').read_text(encoding='utf-8') + json.dumps(demo, ensure_ascii=False)
chars = {ord(c) for c in copy if ord(c) >= 32} | set(range(32, 127))
font = TTFont('C:/Windows/Fonts/NotoSansTC-VF.ttf')
missing = chars - font.getBestCmap().keys()
assert not missing, f'Missing Chinese font glyphs {[chr(c) for c in missing]}'
options = subset.Options()
options.name_IDs = ['*']
options.name_legacy = True
options.name_languages = ['*']
sub = subset.Subsetter(options=options)
sub.populate(unicodes=chars)
sub.subset(font)
font.save(assets / 'NotoSansTC-Preschedule.ttf')
print(f'Prepared {demo["semesterLabel"]}: {len(timetable)+1} courses, {total} credits, {len(PERIODS)} selection dates, {len(chars)} glyphs')
