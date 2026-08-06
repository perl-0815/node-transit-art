# NODE TRANSIT

![NODE TRANSIT preview](public/og.png)

p5.js と Nuxt で制作したジェネラティブ・メディアアートです。ノードは正三角形を充填した格子の頂点に並び、時間とともに成長します。複数の光跡は大きなノードを遠方の目標として選び、必ず6近傍の隣接ノードを一つずつ経由して高速巡回します。各経路は残光を含めて予約され、光跡同士が交差しないよう自律的に次の区間を選びます。

## 開発

```bash
npm install
npm run dev
```

## 本番ビルド

```bash
npm run build
```

公開環境では、canonical URLとリンクプレビュー画像を正しい絶対URLにするため、実行時の環境変数にサイトのオリジンを設定してください。

```bash
NUXT_PUBLIC_SITE_URL=https://example.com node .output/server/index.mjs
```

静的生成する場合は、`npm run generate` の実行時に同じ環境変数を設定します。

画面右上のボタン、またはスペースキーで一時停止・再生できます。
