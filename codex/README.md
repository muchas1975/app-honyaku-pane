# Honyaku Pane for Codex

Mac版Codexに日本語で依頼して、英語の回答を会話欄で日本語で読めます。**Option（⌥）を押すと英語、離すと日本語。** Codex本体や会話履歴は書き換えません。

翻訳はMacにインストールされた[Appleの翻訳機能](https://developer.apple.com/documentation/translation/translationsession)で行います。翻訳用のAPIキーは不要です。Codexの利用条件・料金は変わりません。OpenAIやAppleの公式製品ではありません。

[English](#english) · [Claude Code版](../README.md#honyaku-pane-for-claude-code)

## Codexに頼んで入れる

下の文章をMac版Codexに貼ってください。ターミナルから入れる場合は次の節に進んでください。

```text
このMacに https://github.com/muchas1975/app-honyaku-pane のCodex版（タグ codex-v1.0.0）を入れてください。codex/README.md と実行されるコードを確認し、動作条件が合えばCodexのプラグインとして登録してください。既存設定は残し、フックとMacの権限の承認は私に任せてください。登録結果と、実際に英日翻訳を確認できたかを分けて教えてください。
```

## 必要なもの

- Appleシリコン搭載のMacを推奨。macOS 26.4以降と、Appleの高品質な英日翻訳が使える環境が必要です。この組み合わせ以外は未検証です。
- Mac版Codexと、`codex plugin` が使えるCodex CLI。CLIがPATHにない場合は下の補足を参照してください。
- SwiftとmacOS 26.4以降のSDKを含むXcodeまたはCommand Line Tools、`/usr/bin/python3`。初回は配布されたソースをこのMacでビルドします。

## ターミナルから入れる

```sh
codex plugin marketplace add muchas1975/app-honyaku-pane --ref codex-v1.0.0
codex plugin add honyaku-pane@honyaku-pane
```

1. Codexの設定で「Hooks」を開くか、入力欄の「Review hooks」から `honyaku-pane` の `UserPromptSubmit` を確認して許可します。CLIでは `/hooks` からも確認できます。[Codexのフックの説明](https://learn.chatgpt.com/docs/hooks)
2. プラグインが読み込まれない場合は、進行中の作業を終えてからアプリを開き直してください。新しい会話で依頼を送ると初回ビルドが始まります。初回は少し時間がかかります。
3. 権限が足りないときは、Macの「システム設定」→「プライバシーとセキュリティ」→「アクセシビリティ」で、起動元のアプリを確認して許可します。翻訳モデルが未導入ならMacの言語設定で英語と日本語の翻訳用データをダウンロードします。権限や言語の設定後は、もう一度依頼を送ってください。

`codex` が見つからず、アプリに同梱されたCLIを使う場合は、同じターミナルで次の1行を実行してから上のコマンドを実行できます。該当するファイルがなければ[Codex CLI](https://developers.openai.com/codex/cli/)を用意してください。

```sh
export PATH="/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS:$PATH"
```

## 使い方

新しい会話で「英語で、明日の予定を架空の例で3段落書いて」と頼んでみてください。日本語の訳が出て、Optionキーを押している間だけ元の英文が見えれば動作しています。

| 操作 | 表示 |
|---|---|
| Optionキーを押す | 押している間だけ原文に戻ります。 |
| スクロールする | 移動中は原文。停止から約0.35秒待ち、画面内の訳がそろったらまとめて表示します。初めて読む箇所では翻訳時間もかかります。 |
| 左上の「原文」を押す | 翻訳を一時停止します。「訳文」で再開します。狭い画面では「英」「訳」と表示します。 |
| リンクのある段落にポインタを置く | 元のリンクを操作できます。選択やコピーの対象も原文です。 |

翻訳の準備ができたときだけ、Codexに途中報告と回答を英語で書くよう依頼します。出力の言語指定は優先されます。内部の推論言語を指定・確認する機能はありません。

## データと権限

[フック](hooks/hooks.json)は依頼を送るたびに[起動処理](hook.py)を呼びます。デスクトップ版の判別のため、Codexのセッションファイルの先頭レコードを読みます。入力内容や過去のメッセージを翻訳サービスに送信しません。

[表示処理](Transcript.swift)はアクセシビリティを使い、前面のCodexの会話欄から回答の文字と位置を読みます。スクロールやクリックとOptionキーの状態を表示切り替えに使います。スクリーンショットやキー入力の記録は行いません。訳はメモリ内に最大500文保持し、終了時に消えます。実行ファイルと稼働状態はCodexが用意する `PLUGIN_DATA` に置きます。

## 制限とトラブル対応

- 日本語・英語の発話者見出しを識別します。入力欄、ユーザー発言、ツールの記録、コードブロックは対象外です。段落の一部だけが見えているときや訳が表示領域に入らないとき、翻訳が失敗したときには原文が残ることがあります。
- 数字やコードを検査しても、誤訳や意図しない変換をすべて防ぐことはできません。金額、否定、コマンドなどはOptionキーで原文を確認してください。
- 訳が出ないときは、`codex plugin list` で有効か、フックが承認済みか、英日翻訳とアクセシビリティが使えるかを確認してください。初回ビルドでエラーになる場合は `xcrun --sdk macosx --show-sdk-version` と `swiftc --version` で開発環境を確認してください。
- Codexの画面構造やファイル形式が変わると表示できなくなる場合があります。確認環境はM4、macOS 27.2.1、デスクトップ版26.1218.42203です。

## 削除

```sh
codex plugin remove honyaku-pane@honyaku-pane
codex plugin marketplace remove honyaku-pane
```

プラグインを削除すると、実行中の翻訳処理はプラグインの削除を検出して終了します。Macのアクセシビリティ権限や言語データを勝手に削除することはありません。Codexのプラグイン用データ領域にビルド済みのファイルが残る場合があります。

## English

Honyaku Pane shows Japanese over English replies in Codex for Mac. Hold Option to see the original. The plugin uses the on-device Apple Translation framework. It needs macOS 26.4 or later, a compatible Swift toolchain, the high-fidelity English and Japanese language models, and Accessibility permission. Use the two installation commands above, review the prompt hook in Codex, then start a new desktop conversation. This is an unofficial plugin. Run `./test.sh` from this directory to test translation and display behavior locally.
