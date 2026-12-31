# Deadlock Coach

Мод для Deadlock: разбор после матча, история матчей и курс для новичков прямо в игре. На русском и английском. Пока в разработке, выпуска ещё нет.

A Deadlock mod: a review after each match, match history and a course for new players, right inside the game. In Russian and English. Work in progress, not released yet.

## Что где лежит / What is where

- `docs/`: служебная страница, которую мод открывает внутри игры. Она загружает матчи с [deadlock-api.com](https://deadlock-api.com) и разбирает их. / The helper page the mod opens inside the game. It loads matches from deadlock-api.com and reviews them.
- `engine/`: анализ матчей на Rust, из него собран `docs/coach.wasm`. / The review engine in Rust that `docs/coach.wasm` is built from.

- `mod/`: сам мод: экраны, тексты и сборка файла VPK. / The mod itself: screens, texts and the VPK build.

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
