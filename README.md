# honyaku-pane

Claude Codeが会話欄に書いた英語の返事のすぐ右に、日本語訳を並べて出すmod（プラグイン）です。

*A Claude Code mod that shows a Japanese translation right beside each English reply.*

- 英語の返事は、左に英語、右に日本語訳の横並びになります。
- ツールの実行の合間に出る短い英語の文の一部は、右ではなく、その文のすぐ下に訳が出ます。デスクトップアプリが、この文をmodに描かせず、自分で表示するためです。
- 英語で書かれたツールの説明は、その行の下に訳が出ます。複数のツールが1行にまとめて表示されている間は、中の説明は訳しません。
- 日本語の返事には何もしません。

Anthropicの公式のものではありません。

## 入れ方

ターミナルで、次の1行を実行します。

```bash
claude plugin install honyaku-pane --marketplace muchas1975/app-honyaku-pane
```

入れたあとに始めた会話から、訳が出ます。デスクトップアプリで始めた会話でも同じです。

ターミナルのClaude Codeの中から入れるときは、次の1行です。

```text
/plugin install honyaku-pane --marketplace muchas1975/app-honyaku-pane
```

## やめ方

```bash
claude plugin uninstall honyaku-pane@honyaku-pane
```

## 使う前に知っておくこと

- **Claudeの使用量が増えます。** 翻訳には、あなたのClaude CodeのログインでHaikuとSonnetを使います。英語の返事1つ、合間の短い英語の文1つ、英語のツールの説明1行ごとに1回呼び、訳せなかったときはもう1回だけ呼びます。
- **途中の文はHaiku、最後の報告はSonnetが訳します。** ツールを使いながら書く途中報告、合間の短い文、ツールの説明はHaikuです。ツールを呼ばずに終わる返事はSonnetです。どちらか決められない文も、Sonnetが訳します。
- **途中の文の訳は、間違いが少し増えます。** Haikuの訳は、Sonnetより間違いが多いためです。作者が比べたときは、短い文（合間の文、ツールの説明など）27件のうち2件で、Haikuの訳が誤解を招くものでした。Sonnetは0件でした。大事なことは、左の英語か最後の報告で確かめてください。
- **訳は少し遅れて出ます。** 返事が0.7秒変わらなくなってから訳し始めます。待っている間は「翻訳中…」と出ます。訳せなかったときは、もう一度翻訳するボタンが出ます。
- **画面に表示された文だけを訳します。** ほかの会話を見ている間に進んだ分は、その文まで画面を動かしたときに訳し始めます。
- **押せなくなるリンクがあります。** 横並びにするとき、英語の返事をこのmodが描き直します。`https:`・`http:`・`file:` 以外のリンク（フォルダ内のファイルへのリンクなど）は、ただの文字になります。
- **動かして確かめた環境** は、macOSのClaude Codeデスクトップアプリ（Claude Code 2.1.354）です。

## 中身

コードは [hooks/register.tsx](hooks/register.tsx) の1ファイルです。翻訳の指示文は、その中の `SYSTEM` にあります。

直したあとの検査は、このフォルダで次の2つを実行します。

```bash
claude plugin validate .
```

```bash
claude plugin test .
```
