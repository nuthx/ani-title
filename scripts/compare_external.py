"""Local, offline comparison on the frozen current test set."""
import json
import os
import re
import sys
from time import perf_counter

from to_bio import convert, language, read_jsonl

from paths import BENCH_RESULTS, CACHE, DATASETS, EXPERIMENTS, TRAINING, TRAIN_PREDS

RESULTS = BENCH_RESULTS
EXTERNAL = TRAINING / 'external'
MODEL_DIRS = {
    'ani': EXTERNAL / 'anifilebert',
    'att': EXTERNAL / 'atttc',
    'bgm': EXTERNAL / 'bgm-tagger-bilstm',
}
CURRENT = DATASETS
os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['HF_HOME'] = str(CACHE / 'hf')
LANG = dict(TITLE_EN='latin', TITLE_JP='japanese', TITLE_ZH='chinese',
            TITLE_LATIN='latin', TITLE_CHS='chinese', TITLE_CHT='chinese',
            TITLE_JPN='japanese', TITLE_MIXED='unknown', TitleEntity=None)


def bio(text, offsets, tags, join_season=False):
    spans = []
    prev = None
    for (a,b), tag in zip(offsets, tags, strict=True):
        kind = tag[2:]
        if join_season and kind == 'SEASON_NUMBER' and spans:
            # AT TTC separates seasons. Only attach an adjacent season marker.
            gap = text[spans[-1][1]:a]
            if not gap.strip() or re.fullmatch(r'\s*(?:S|Season)\s*',gap,re.I):
                spans[-1][1] = b
        if kind in LANG and b > a:
            if tag.startswith('I-') and prev == kind:
                spans[-1][1] = b
            else:
                spans.append([a,b,LANG[kind]])
        prev = kind if b > a else None
    return [[text[a:b].strip(),lang] for a,b,lang in spans if text[a:b].strip()]


def constrained(labels):
    # AniFileBERT's IOB2 transition constraints.
    import numpy as np
    n = len(labels)
    mask = np.zeros((n,n), dtype=np.float32)
    for i, tag in enumerate(labels):
        if tag.startswith('I-'):
            mask[:,i] = -np.inf
            mask[[labels.index('B-'+tag[2:]),i],i] = 0

    def decode(scores):
        dp = scores[0] + mask[labels.index('O')]
        back = []
        for score in scores[1:]:
            candidates = dp[:,None] + mask
            back.append(candidates.argmax(0))
            dp = candidates.max(0) + score
        path = [dp.argmax()]
        for step in reversed(back):
            path.append(step[path[-1]])
        return [labels[k] for k in reversed(path)]
    return decode


def onnx(name):
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer
    join_season = name == 'att-season'
    if join_season:
        name = 'att'
    folder = MODEL_DIRS[name]
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(str(next(folder.glob('*.onnx'))), options,
                                   providers=['CPUExecutionProvider'])
    mapping = json.loads((folder/'config.json').read_text())['id2label']
    labels = [mapping[str(i)] for i in range(len(mapping))]
    if name == 'ani':
        vocab = json.loads((folder/'vocab.json').read_text())
        decode = constrained(labels)

        def ani(text):
            chars = text[:126]
            ids = [2]+[vocab.get(c,1) for c in chars]+[3]
            data = np.array([ids+[0]*(128-len(ids))],dtype=np.int64)
            scores = session.run(None,dict(input_ids=data,attention_mask=(data!=0).astype(np.int64)))[0]
            tags = decode(scores[0,1:len(chars)+1])
            return bio(text,enumerate(range(1,len(chars)+1)),tags)
        return ani

    tokenizer = Tokenizer.from_file(str(folder/'tokenizer.json'))

    def predict(text):
        enc = tokenizer.encode(text)
        feed = dict(input_ids=[enc.ids],attention_mask=[enc.attention_mask])
        outputs = session.run(None,{k:np.asarray(v,dtype=np.int64) for k,v in feed.items()})
        return bio(text,enc.offsets,[labels[k] for k in outputs[0][0].argmax(1)],join_season)
    return predict


def external(name, texts):
    if name == 'bgm':
        import torch
        from bgm_tagger import BiLSTM
        torch.backends.mkldnn.enabled = False
        torch.set_num_threads(1)
        model = BiLSTM.from_pretrained(str(MODEL_DIRS['bgm'])).eval()
        tags = model.predict(*texts,return_type='bio')
        return [bio(t,enumerate(range(1,len(t)+1)),seq)
                for t,seq in zip(texts,tags,strict=True)]
    predict = onnx(name)
    return [predict(text) for text in texts]


def compare(rows):
    results = {}
    self_sources = [
        ('joint', EXPERIMENTS / 'joint-full.json', 'joint'),
        ('crf-lr', EXPERIMENTS / 'two-stage-full.json', 'crf-lr'),
        ('crf-svm', EXPERIMENTS / 'two-stage-full.json', 'crf-svm'),
    ]
    for label, path, key in self_sources:
        if path.exists():
            data = json.loads(path.read_text())
            if all(r['id'] in data and key in data[r['id']] for r in rows):
                results[label] = [[[r['text'][a:b], lang] for a, b, lang in data[r['id']][key]] for r in rows]
    for name in ('ani', 'att', 'att-season', 'bgm'):
        pred_file = RESULTS / f'{name}.pred.json'
        if pred_file.exists():
            data = json.loads(pred_file.read_text())
            results[name] = [data[r['id']] for r in rows]
    gold = []
    for r in rows:
        gold.append([[r['text'][s['start']:s['end']],
                      s['lang']]
                     for s in convert(r)['spans']])
    metrics = {}
    for name, guesses in results.items():
        scores = []
        for expected, guess in zip(gold,guesses,strict=True):
            truth, pred = ([v for v,_ in group] for group in (expected,guess))
            scores.append(dict(first=truth[:1]==pred[:1], any_hit=bool(set(truth)&set(pred)),
                               all_titles=truth==pred, typed=expected==[[v,language(lang)] for v,lang in guess]))
        metrics[name] = {}
        for split, indices in [('all',range(len(rows))),('single',[i for i,g in enumerate(gold) if len(g)==1]),
                               ('multi',[i for i,g in enumerate(gold) if len(g)>1]),
                               ('added',range(100,len(rows)))]:
            counts = {k:sum(scores[i][k] for i in indices) for k in scores[0]}
            if name == 'bgm':
                counts.pop('typed')
            metrics[name][split] = dict(n=len(indices),**counts)
        print(name,metrics[name]['all'],metrics[name]['single']['all_titles'],metrics[name]['multi']['all_titles'])
    (RESULTS/'metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')
    with (RESULTS/'comparison.jsonl').open('w') as f:
        for i,r in enumerate(rows):
            record = dict(id=r['id'],text=r['text'],gold=gold[i],**{k:v[i] for k,v in results.items()})
            print(json.dumps(record,ensure_ascii=False),file=f)


if __name__=='__main__':
    args = sys.argv[1:]
    train = '--train' in args
    if train:
        args.remove('--train')
    run_all = '--all' in args
    if run_all:
        args.remove('--all')
    dest = TRAIN_PREDS if train else RESULTS
    dest.mkdir(parents=True, exist_ok=True)
    rows = read_jsonl(CURRENT/('train.jsonl' if train else 'test.jsonl'))
    targets = args
    if run_all:
        targets = ['ani', 'att-season', 'bgm'] if train else ['att', 'att-season', 'ani', 'bgm']
    for name in targets:
        start = perf_counter()
        predictions = external(name,[r['text'] for r in rows])
        data = {r['id']:p for r,p in zip(rows,predictions,strict=True)}
        (dest/f'{name}.pred.json').write_text(json.dumps(data,ensure_ascii=False))
        print(name,len(data),round(perf_counter()-start,2),flush=True)
    if not train and (run_all or not args):
        compare(rows)
