# 当前数据集与训练入口

## 从 Git 中的数据开始

在 training 目录运行。只需要 Python 3.12、uv 和仓库中的两个 JSONL 文件。无需重新下载 Nyaa 页面、调用 AI 或安装外部模型即可训练。

```sh
uv sync --frozen
.venv/bin/python scripts/evaluate_v1.py
.venv/bin/python scripts/evaluate_v1.py --train
.venv/bin/python scripts/evaluate_v1.py --score
```

[训练集](../datasets/train.jsonl) 包含 10,000 条发布记录，[测试集](../datasets/test.jsonl) 包含 1,000 条冻结样本。三个方案的训练产物保存在本机 `models/`，全部属于实验输出。

## 复查和清洗当前数据

本次入库的 169 条修订来自三轮完整识别和分歧复核，另用新版提示词的两轮全量结果及第三轮已有的 7,649 条交叉检查。只采纳新版所有可用结果均支持、且通过抽查和约束校验的修订。网关返回 401 后新版五轮任务暂停，新增的 789 条未复核分歧保留原标注。本机 `experiments/clean_multi_verified/` 保存本次入库明细，`experiments/clean_multi/` 保存新版续跑进度。旧提示词中有一条示例与冻结测试集发布名相同，现已改用虚构示例。

续跑时以已修订的训练集为基准。核对发布名、ID、测试集及四份预测后，已将旧目录中 27,649 条有效识别结果按来源标记并复制到本机 `experiments/clean_multi_flash/`。这些结果均来自 `group/auto-deepseek`，后续识别、复核、确认和裁决也只调用该模型。没有本机缓存时从第一轮开始。

默认使用本机网关 `http://127.0.0.1:3425/v1/chat/completions`，可通过 `DEEPSEEK_URL` 指定地址。需要凭据时设置 `MAGPIE_API_KEY`。脚本读取 `experiments/train_preds/` 中 ani、att-season、bgm、zan 的已有预测作为参考。已有这四份预测时直接执行清洗。

```sh
.venv/bin/python scripts/clean_multi.py rounds
.venv/bin/python scripts/clean_multi.py review
.venv/bin/python scripts/clean_multi.py build --no-apply
cat experiments/clean_multi_flash/summary.json
.venv/bin/python scripts/clean_multi.py build
.venv/bin/python scripts/evaluate_v1.py
```

- 默认独立识别五轮。每轮打乱发布名顺序和四份参考的顺序，不提供原标注或上一轮答案。英语与罗马音统一标为 `latin`。
- 各轮有分歧、各轮都与原标注不同或原标注可疑时，逐条高推理复核。候选去重并打乱。新答案需再次独立确认，仍有分歧时追加一次最高推理级别的裁决。
- 默认每批识别 32 条、复核 8 条，并发 8。固定提示词前缀，各批输入使用紧凑 JSON。每次收到网关响应后在 `usage.jsonl` 记录批量、状态码及网关提供的用量，缺失的用量记为 null。
- 超时后等待并重试，默认每次最多 300 秒，共尝试 6 次。遇到额度耗尽或 HTTP 401、402、403、429 即停止发送，恢复后重跑对应命令即可续传。调整轮数时，所有阶段使用相同的 `--rounds` 值。
- `experiments/clean_multi_flash/` 保存原始备份 `train.before.jsonl`、输入指纹和逐轮缓存。重新开始一批清洗前，先将该目录改名归档。
- `build --no-apply` 输出 `train.clean.jsonl`、逐条裁决 `decisions.jsonl`、修订 `changes.jsonl` 和保留原标注的异常记录 `quarantine.jsonl`。检查后执行 `build` 才会替换训练集。缺少轮次或复核时构建会停止。
- 测试集仅用于本地校验。写入前检查别名隔离、同名语言冲突、别名出现次数上限和 BIO 往返。触及约束的修订保留原标注。

如需重新生成三份外部预测，可在网页 `/evaluate` 点击「刷新训练集参考」，或执行：

```sh
.venv/bin/python scripts/compare_external.py --train --all
```

## 当前 3 个模型

每次训练会生成 3 个相互独立的模型子目录，位于 `models/`，下游可按目录直接加载供用户选择：

- `models/joint/`（联合 CRF）：单阶段联合语言 BIO CRF，包含 `model.crfsuite`、`meta.json`
- `models/crf-lr/`（CRF + 逻辑回归）：两阶段，包含 `boundary.crfsuite`、`language.json`、`meta.json`
- `models/crf-svm/`（CRF + 线性 SVM）：两阶段，包含 `boundary.crfsuite`、`language.json`、`meta.json`
- `experiments/joint-full.json`、`experiments/two-stage-full.json` 保存测试集回放缓存
- `experiments/metrics.json` 保存冻结测试集结果（各模型指标同时写入各自 `meta.json`）

运行一条样例（可加 `--model joint|crf-lr|crf-svm` 指定单个模型）：

```sh
.venv/bin/python scripts/predict.py --model-dir models --grouped \
  '[Moozzi2] Zombie Land Saga Yumeginga Paradise [ ゾンビランドサガ ゆめぎんがパラダイス ] (BD 1920x1080 HEVC QAAC_FLAC) - Movie + Tokuten BD'
```

`models/` 全部不提交 Git。下游项目按模型目录提供给用户自由选择。
