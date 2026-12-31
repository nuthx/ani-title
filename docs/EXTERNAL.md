# 当前版本外部解析器对照

在同一份 [1,000 条测试集](../datasets/test.jsonl) 上离线推理。自训 A/B/C 使用 10,000 条训练后的权重，重放与缓存逐条一致。外部模型没有微调。测试集由 AI 标注，标注口径与自训集一致，无法排除外部模型训练时见过部分 Nyaa 标题。结果只衡量对本项目标注的符合程度，未查询 Bangumi 或验证自动重命名。

## 实测结果

表内为命中条数。首条按原文出现顺序比较，任一命中允许多猜，全部命中要求所有标题字符串和顺序完全一致，不能漏或多。保留大小写、内部空格和标点。含语言一栏额外要求语言全部正确，英语与罗马音合为 `latin`。单标题与多标题两列都按全部命中计分。

| 方案                   | 首条 /1000 | 任一 /1000 | 全部 /1000 | 含语言 /1000 | 单标题 /675 | 多标题 /325 |
| ---------------------- | ---------: | ---------: | ---------: | -----------: | ----------: | ----------: |
| A · CRF + LR           |        782 |        805 |        720 |          671 |         514 |         206 |
| B · CRF + SVM          |        782 |        805 |        720 |          672 |         514 |         206 |
| C · 联合 CRF           |        795 |        822 |        732 |          701 |         506 |         226 |
| AT TTC INT8            |        715 |        765 |        644 |          618 |         453 |         191 |
| AT TTC INT8 加季度回拼 |        766 |        807 |        690 |          662 |         477 |         213 |
| AniFileBERT            |        579 |        615 |        417 |          402 |         396 |          21 |
| BGM Tagger             |        321 |        389 |        168 |            — |         110 |          58 |
| Zantetsu 规则          |        400 |        400 |        343 |            — |         343 |           0 |

仅看后加入的 900 条，C 全部命中 654 条，AT TTC 原始命中 584 条，季度回拼后命中 625 条。C 的优势主要在多标题。只有一个标题时，A/B 比 C 多对 8 条。

## 差异与限制

- [AT TTC](https://huggingface.co/sheey/atttc-distilbert-mikan-nyaa-39k) 使用发布的 WordPiece 偏移与逐 token 最高分，取 TITLE_ZH、TITLE_JP、TITLE_EN，排除分集名。另做了一次探索性适配，将紧邻标题的 SEASON_NUMBER 连同间隔的空格、S 或 Season 拼回原文。例如 Fruits Basket S2。该规则是看过测试样例后添加的，改对 49 条，改错 3 条，需在新数据上复核。
- C 与适配后的 AT TTC 同对 583 条，仅 C 对 149 条，仅 AT TTC 对 107 条，同错 161 条。C 会把 Kyuuketsuki Sugu Shinu 后的 Vol 1 并进标题，也会漏掉【我推的孩子】后的两种别名。AT TTC 在这两条上正确，但有时会把 (2014) 中的年份当成另一个标题。建议在训练集上挖掘同类分歧做复核，保留测试集隔离。两者同时运行时也无法直接知道谁对。
- [AniFileBERT](https://huggingface.co/ModerRAS/AniFileBERT) 使用字符词表、128 位 ONNX 和约束 BIO 解码，原文最多 126 字符。只取文件名 TITLE 字段，简繁合为中文，MIXED 记 unknown，不用搜索词后处理。67 条输入超长，长度限制内仍只有 413/933 全对。325 条多标题中有 134 条输出数量偏少。
- [BGM Tagger](https://huggingface.co/jiangzhexin/bgm-tagger-bilstm) 用官方包 predict 的 BIO TitleEntity。432 条预测数量多于标注，例如将 mkv、x264 也标为标题。两个 PyTorch 版本的 1,000 条输出一致，复现用 2.14.0。
- [Zantetsu](https://github.com/enrell/zantetsu/tree/2bbe08d190a57b44d06a42bf300c7897b397def4) 用 Rust 源码中的 HeuristicParser，只输出单标题。未在仓库或 GitHub Releases 找到 Neural CRF 权重，未测该神经模型。
- 所有权重体积均只算模型文件。C 约 644 KiB，AT TTC INT8 约 129.5 MiB，AniFileBERT 约 18.8 MiB，BGM 约 11.8 MiB。

## 本地复现

依赖已统一写入根目录 `pyproject.toml`，使用 `.venv` 运行。四个原方案中已移除需要 Rust 编译的 Zantetsu，仅保留 AT TTC、AniFileBERT、BGM Tagger 三个模型。

在网页工作台 `/evaluate` 页面点击「更新外部模型」即可直接从 Hugging Face 拉取最新权重到 `external/<model>/`（上游未变更自动跳过），然后点击「运行外部对照」或「刷新训练集参考」。也可以在命令行直接运行：

```sh
.venv/bin/python scripts/compare_external.py --all
.venv/bin/python scripts/compare_external.py --train --all
```

[逐条对比](../experiments/benchmark/results/comparison.jsonl) 包含原文、标注和每种预测。[统计文件](../experiments/benchmark/results/metrics.json) 包含各子集计数。本次外部预测缓存不进入 Git。
