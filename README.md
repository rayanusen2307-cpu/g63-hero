# G63 — первый экран сайта премиум-аренды

![Финальный кадр](docs/preview.webp)

Ночная 3D-сцена на Three.js: Mercedes-AMG G63 выезжает из темноты, камера облетает его за 15 секунд, затем машину можно вращать мышью, пальцем или стрелками.

Vite, обычный JavaScript, Three.js, GSAP. Без React и загрузок с чужих серверов.

## Запуск

```sh
npm install
npm run dev      # разработка
npm run build    # сборка в dist/, кладётся в любую папку хостинга
npm run shots    # контрольные кадры в shots/ (нужен Chrome)
```

## Что где

- `src/content.js` — название, телефон, цифры (сейчас заглушки)
- `src/path.js` — траектория камеры, `node scripts/check-path.mjs` проверяет её
- `src/scene.js`, `src/ground.js`, `src/air.js` — машина и свет, мокрый асфальт, туман
- `scripts/prepare_model.py` — подготовка модели в Blender: материалы, колёса, запекание затенения

## Авторы и лицензии

Модель, текстуры и шрифт: [CREDITS.md](public/CREDITS.md). Проект не связан с Mercedes-Benz Group AG.
