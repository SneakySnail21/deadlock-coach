# Deadlock Coach

Мод для Deadlock: разбор после матча, история матчей и курс для новичков прямо в игре. На русском и английском. Тестовая версия 0.2: [установить или скачать](https://sneakysnail21.github.io/deadlock-coach/).

A Deadlock mod: a review after each match, match history and a course for new players, right inside the game. In Russian and English. Test version 0.2: [install or download](https://sneakysnail21.github.io/deadlock-coach/).

## Что где лежит / What is where

- `docs/`: служебная страница, которую мод открывает внутри игры. Она загружает матчи с [deadlock-api.com](https://deadlock-api.com) и разбирает их. / The helper page the mod opens inside the game. It loads matches from deadlock-api.com and reviews them.
- `engine/`: анализ матчей на Rust, из него собран `docs/coach.wasm`. / The review engine in Rust that `docs/coach.wasm` is built from.

- `mod/`: сам мод: экраны, тексты и сборка файла VPK. / The mod itself: screens, texts and the VPK build.

- `docs/source/`: источник для Deadlock Mod Manager, его пишет `make-source.mjs`. / The Deadlock Mod Manager source, written by `make-source.mjs`.

## ИИ / AI

Мод сделан с помощью Claude (Anthropic): он написал почти весь код, интерфейс и тексты. / Made with Claude (Anthropic), which wrote nearly all of the code, interface and texts.

## Данные / Data

Страница отправляет сервису deadlock-api.com номер аккаунта и номера матчей. Разборы хранятся только на компьютере игрока. Счётчиков посещений и рекламы нет.

The page sends the account number and match numbers to deadlock-api.com. Reviews are stored only on the player's computer. No analytics, no ads.

## Сборка / Build

```sh
cd engine
node fixtures.mjs
cargo test
cargo build --release --target wasm32-unknown-unknown
cd ..
node tests/page.mjs
```

```sh
cd mod
dotnet build tools/layout -o build/layout
node tools/bundle.cjs build/mod.js
node tools/build.cjs build/mod.js build/pak01_dir.vpk
```

## Лицензия / License

GPL-3.0. Мод не связан с Valve. / Not affiliated with Valve.
