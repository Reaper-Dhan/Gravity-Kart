# Downloads the CC0 orchestral samples the score is rendered from (VSCO 2 Community Edition).
#   python3 tools/audio/fetch_samples.py
import concurrent.futures as cf, os, re, urllib.parse, urllib.request

ROOT = 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/'
OUT = os.path.expanduser('~/.cache/gravity-kart-assets/fx/vsco')
S, P = 'Strings/', 'VSCO 1 Percussion/'
NOTES = lambda d, pattern, names: {f'{d}/{pattern.format(n)}' for n in names.split()}
# instrument -> files
WANT = {
    'celli': NOTES(S + 'Cello Section/spic', 'spic_{}_v2_RR1.wav', 'C1 E1 G1 B1 D2 F2 A2 C3 E3 G3'),
    'celli_long': NOTES(S + 'Cello Section/susvib', 'susvib_{}_v1_1.wav', 'C1 E1 G1 B1 D2 F2 A2 C3 E3 G3'),
    'violins': NOTES(S + 'Violin Section/Spic', 'VlnEns_Spic_{}_v2_rr1.wav', 'G2 B2 D3 F#3 A3 C4 E4 G4 B4'),
    'violins_long': NOTES(S + 'Violin Section/susVib', 'VlnEns_susVib_{}_v1.wav', 'G2 B2 D3 F#3 A3 C4 E4 G4 B4'),
    'violas_long': NOTES(S + 'Viola Section/susvib', 'ViolaEns_susvib_{}_v1_1.wav', 'C2 E2 G2 B2 D3 F3 A3 C4 E4'),
    'bass': NOTES(S + 'Solo Contrabass/Pizz', 'BKCtbss_Pizz_{}_v1_rr1.wav', 'E0 G0 A#0 C1 E1 A1 C#2 E2 G#2'),
    'horn': NOTES('Brass/F Horn/sus', 'MOHorn_sus_{}_v1_1.wav', 'C1 D#1 G1 A#1 D2 F2 A2 C3 D4 F4'),
    'trombone': NOTES('Brass/Tenor Trombone/sus', 'tenortbn_sus_{}_v2_1.wav', 'A#0 D#1 F1 A#1 D2 F2 C3 D#3 F3'),
    'flute': NOTES('Woodwinds/Flute/susvib', 'LDFlute_susvib_{}_v1_1.wav', 'C3 E3 A3 C4 E4 A4 C5 E5 A5'),
    'clarinet': NOTES('Woodwinds/Clarinet/susLong', 'DCClar_susLong_{}_v1_rr1_sum.wav', 'D2 F2 A#2 D3 F3 A#3 D4 F4 A#4'),
    'harp': {S + f'Harp/KSHarp_{n}.wav' for n in 'C3_mf E3_mf G3_mf B3_mf D4_mf F4_mf A4_mf C5_mf E5_mf G1_mp A2_mf D2_mf F2_mf'.split()},
    'marimba': NOTES('Percussion/Marimba', 'Marimba_hit_Outrigger_{}_loud_01.wav', 'C2 F1 G2 B2 F3 C4 G4 B4 F5'),
    'piano': NOTES('Keys/Upright Nr1', 'UR1_{}_mf_RR2.wav', 'C1 G1 C2 G2 C3 G3 C4 G4 C5 G5 C6'),
    'timpani': {f'Percussion/Timpani/Timpani{i}_Hit_v3_rr1_Sum.wav' for i in range(1, 6)},
    'kick': {P + f'drums/bass/{n}.wav' for n in 'bdrum_ff_1 bdrum_muted_ff_1 bdrum_muted_fff_1 bdrum_mp_1'.split()},
    'snare': {P + f'drums/snare/drum3_marching/snare3_{n}.wav' for n in 'f_1 f_2 mp_1 p_1 p_2 pp_1 pp_2 rimshot_f_1'.split()},
    'shaker': {P + f"varWood/Camo's Shaker/shake{i}.wav" for i in range(1, 9)},
    'wood': {P + f'varWood/{n}.wav' for n in 'claves_mf claves_mp wood_click_f wood_click_mp tambourine_down_2 tambourine_down_3 tambourine_up_2 guiro_short'.split()},
    'cymbal': {P + f'varMetal/Cymbals/susp/susp_hit_{n}.wav' for n in 'softmall_ff softmall_mp softmall_p softmall_roll2_cresc woodmall_mp'.split()},
}

def get(item):
    name, path = item
    out = f'{OUT}/{name}/{path.rsplit("/", 1)[1]}'
    if os.path.exists(out):
        return None
    try:
        data = urllib.request.urlopen(urllib.request.Request(ROOT + urllib.parse.quote(path), headers={'User-Agent': 'asset-fetch'}), timeout=120).read()
    except Exception as e:
        return f'{path}: {e}'
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, 'wb').write(data)

with cf.ThreadPoolExecutor(6) as pool:
    for error in pool.map(get, [(k, f) for k, files in WANT.items() for f in files]):
        if error:
            print(error)
