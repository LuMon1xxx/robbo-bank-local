# ЗАПУСК И ПРОВЕРКА (RobboBank v0.2.0)

Для повседневной работы запускайте собранное десктоп-приложение **`RobboBank.exe`** — подробная памятка в [README-УЧИТЕЛЮ.md](README-УЧИТЕЛЮ.md).

## Запуск из исходников (для разработки и сборки)

Требуются Node.js LTS (v20+) и Rust (`cargo`).

```bash
npm install
npm run tauri dev
```

## Сборка установщика / exe

```bash
npm run tauri build
```

## Проверка перед релизом

```bash
npm test                                  # Vitest (домен, memoryBackend, capabilities, UI)
npm run lint                              # oxlint (0 предупреждений)
npm run build                             # tsc -b + vite build
cd src-tauri && cargo test && cargo check # Rust-инварианты и миграции SQLite
```
