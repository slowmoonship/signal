# dwd_btc_daily 数据许可

这份许可只约束数据，不约束 Signal 仓库里的代码。
代码与数据是两件事。不得把本数据集声明为 MIT、CC0，或无条件可商用。

This license covers the data only. It does not cover the source code in the Signal repository.
Do not relabel this dataset as MIT, CC0, or unrestricted commercial data.

## 已开放字段

已开放字段来自 Coin Metrics Community。上游说明该数据可在 CC BY-NC 4.0 下用于非商业目的。
Signal 已在发布的 JSON 中带上许可名称和全文链接，并在此再次随文件分发。

CC BY-NC 4.0 允许为非商业目的复制、分发和改编，但必须署名，并保留许可链接。
非商业指主要目的不是商业优势或金钱报酬。
派生字段沿用父数据的约束：净流入是流入减流出，算力是 TH/s 乘以 10¹²。这两处都标明了改动。

署名 / Attribution: Coin Metrics

许可全文 / License: https://creativecommons.org/licenses/by-nc/4.0/

上游社区接口说明指出 Community 数据以 Creative Commons 许可提供给非商业使用。
Coin Metrics 自己的社区数据归档同样使用 CC BY-NC 4.0。

| 字段 | 上游 | 许可 | 署名 | 商业使用 |
| --- | --- | --- | --- | --- |
| price_usd | PriceUSD | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| market_cap_usd | CapMrktCurUSD | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| circulating_supply_btc | SplyCur | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| active_addresses | AdrActCnt | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| tx_count | TxCnt | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| block_count | BlkCnt | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| hashrate_hs | HashRate | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| issuance_btc | IssTotNtv | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| issuance_usd | IssTotUSD | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| total_fees_btc | FeeTotNtv | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| exchange_inflow_btc | FlowInExNtv | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| exchange_outflow_btc | FlowOutExNtv | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| exchange_netflow_btc | FlowInExNtv, FlowOutExNtv | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| exchange_balance_btc | SplyExNtv | CC BY-NC 4.0 | Coin Metrics | 不允许 |
| mvrv | CapMVRVCur | CC BY-NC 4.0 | Coin Metrics | 不允许 |

## 未开放

没有因许可被排除的字段。


不能确认再分发权限的字段不会为了凑满列而填数。
mempool.space 没有公开许可条款，因此一旦某列的已发布来源落在它上面，该列就不进入下载。
